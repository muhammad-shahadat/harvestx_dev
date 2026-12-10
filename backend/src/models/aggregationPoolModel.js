import { AGGREGATION_ORDER_NOTIFICATIONS } from '../config/aggregation.js';
import { scopeFilter, scopeValue } from './orderModel.js';

// FR-17, FR-18, SCHEMA_PLAN §6. A pool's total only changes while its row is locked, and an order
// that is already in a pool is only changed by a transaction that locked the pool first. Holding
// the pool therefore means no order of it is counted or confirmed twice (FR-17d).
//
// Lock order: an order that is not in a pool yet (requested, changes_proposed), then the pool,
// then the pool's orders, then listings. Code acting on an order that may be pooled locks the pool
// before the order.

const POOL_COLUMNS = 'id, district_id, crop_id, status, total_kg, deadline_at, reached_at';

// One open pool per district and crop (partial unique index). The deadline starts from the order
// that opens it, with that order's copy of the setting (FR-38b). A parallel accept that opened the
// pool first wins; this one then does nothing and uses that pool.
export const ensureOpenPool = async (client, { districtId, cropId, orderId }) => {
  await client.query(
    `INSERT INTO aggregation_pools (district_id, crop_id, deadline_at)
     SELECT $1, $2, now() + make_interval(
              hours => (s.settings_used #>> '{aggregation_deadline_hours,value}')::int)
       FROM orders o
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
      WHERE o.id = $3
     ON CONFLICT (district_id, crop_id) WHERE status IN ('collecting', 'reached') DO NOTHING`,
    [districtId, cropId, orderId],
  );
};

export const lockOpenPool = async (client, districtId, cropId) => {
  const { rows } = await client.query(
    `SELECT ${POOL_COLUMNS}
       FROM aggregation_pools
      WHERE district_id = $1 AND crop_id = $2 AND status IN ('collecting', 'reached')
        FOR UPDATE`,
    [districtId, cropId],
  );
  return rows[0] ?? null;
};

export const lockPoolById = async (client, poolId) => {
  const { rows } = await client.query(
    `SELECT ${POOL_COLUMNS}, closed_at
       FROM aggregation_pools
      WHERE id = $1
        FOR UPDATE`,
    [poolId],
  );
  return rows[0] ?? null;
};

// FR-17a: the order's kg join the total. The pool's deadline is the latest deadline of the orders
// in it, so an order that joins late still gets its full period.
export const addOrderToPool = async (client, scope, poolId, orderId) => {
  const { rows } = await client.query(
    `UPDATE aggregation_pools p
        SET total_kg = p.total_kg + o.counted_kg,
            deadline_at = greatest(p.deadline_at, coalesce(o.aggregation_deadline_at, p.deadline_at)),
            updated_at = now()
       FROM orders o
      WHERE p.id = $1 AND o.id = $2 AND ${scopeFilter(3)} AND o.aggregation_pool_id = p.id
     RETURNING p.id, p.status, p.total_kg`,
    [poolId, orderId, scopeValue(scope)],
  );
  return rows[0] ?? null;
};

// FR-17b. Compared in SQL so the quantities never become JS numbers.
export const reachPoolIfMet = async (client, poolId, minKg) => {
  const { rows } = await client.query(
    `UPDATE aggregation_pools
        SET status = 'reached', reached_at = now(), updated_at = now()
      WHERE id = $1 AND status = 'collecting' AND total_kg >= $2::numeric
     RETURNING ${POOL_COLUMNS}`,
    [poolId, minKg],
  );
  return rows[0] ?? null;
};

// FR-17f, FR-18c: an order that leaves (cancelled, expired) no longer counts. It keeps its pool id
// and counted_kg as a record of what it added; the total is what still counts.
export const removeOrderFromPool = async (client, scope, orderId) => {
  const { rows } = await client.query(
    `UPDATE aggregation_pools p
        SET total_kg = greatest(p.total_kg - o.counted_kg, 0), updated_at = now()
       FROM orders o
      WHERE o.id = $1 AND ${scopeFilter(2)} AND p.id = o.aggregation_pool_id
     RETURNING p.id, p.district_id, p.crop_id, p.status, p.total_kg, p.reached_at`,
    [orderId, scopeValue(scope)],
  );
  return rows[0] ?? null;
};

export const closePool = async (client, poolId, closedBy) => {
  const { rows } = await client.query(
    `UPDATE aggregation_pools
        SET status = 'closed', closed_at = now(), closed_by = $2, updated_at = now()
      WHERE id = $1 AND status IN ('collecting', 'reached')
     RETURNING id`,
    [poolId, closedBy],
  );
  return rows[0] ?? null;
};

// FR-18a: totals only, never another buyer's order. The open pool, if any, and the active
// threshold of one district and crop.
export const findProgress = async (client, districtId, cropId) => {
  const { rows } = await client.query(
    `SELECT t.min_kg AS threshold_kg, p.id AS pool_id, p.status AS pool_status,
            coalesce(p.total_kg, 0)::numeric(14,3) AS total_kg, p.deadline_at, p.reached_at,
            greatest(t.min_kg - coalesce(p.total_kg, 0), 0)::numeric(14,3) AS remaining_kg
       FROM (SELECT $1::smallint AS district_id, $2::integer AS crop_id) k
       LEFT JOIN aggregation_thresholds t
              ON t.district_id = k.district_id AND t.crop_id = k.crop_id AND t.is_active
       LEFT JOIN aggregation_pools p
              ON p.district_id = k.district_id AND p.crop_id = k.crop_id
             AND p.status IN ('collecting', 'reached')`,
    [districtId, cropId],
  );
  return rows[0];
};

// --- Operations (FR-17c, FR-17f, FR-35c, FR-35d) -------------------------------------------------

// Counts per pool: what still counts, what is confirmed, and what left (the reduced total).
const POOL_LIST_COLUMNS = `p.id, p.district_id, d.name_bn AS district_name_bn,
         d.name_en AS district_name_en, p.crop_id, c.name_bn AS crop_name_bn,
         c.name_en AS crop_name_en, p.status, p.total_kg, t.min_kg AS threshold_kg,
         p.opened_at, p.deadline_at, p.reached_at, p.closed_at, p.closed_by, p.updated_at,
         (SELECT count(*)::int FROM orders o
           WHERE o.aggregation_pool_id = p.id AND o.order_status = 'awaiting_aggregation')
           AS waiting_order_count,
         (SELECT count(*)::int FROM orders o
           WHERE o.aggregation_pool_id = p.id
             AND o.order_status NOT IN ('awaiting_aggregation', 'cancelled', 'rejected', 'expired'))
           AS confirmed_order_count,
         (SELECT coalesce(sum(o.counted_kg), 0)::numeric(14,3) FROM orders o
           WHERE o.aggregation_pool_id = p.id
             AND o.order_status IN ('cancelled', 'rejected', 'expired'))
           AS released_kg`;

const POOL_LIST_JOINS = `FROM aggregation_pools p
       JOIN districts d ON d.id = p.district_id
       JOIN crops c     ON c.id = p.crop_id
       LEFT JOIN aggregation_thresholds t
              ON t.district_id = p.district_id AND t.crop_id = p.crop_id AND t.is_active`;

const POOL_FILTER = `($1::text IS NULL OR p.status = $1)
        AND ($2::smallint IS NULL OR p.district_id = $2)
        AND ($3::integer IS NULL OR p.crop_id = $3)`;

const poolFilterValues = ({ status, districtId, cropId }) => [status, districtId, cropId];

export const countPools = async (client, filter) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM aggregation_pools p WHERE ${POOL_FILTER}`,
    poolFilterValues(filter),
  );
  return rows[0].total;
};

export const findPools = async (client, filter, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${POOL_LIST_COLUMNS}
       ${POOL_LIST_JOINS}
      WHERE ${POOL_FILTER}
      ORDER BY p.opened_at DESC, p.id
      LIMIT $4 OFFSET $5`,
    [...poolFilterValues(filter), limit, offset],
  );
  return rows;
};

export const findPoolById = async (client, poolId) => {
  const { rows } = await client.query(
    `SELECT ${POOL_LIST_COLUMNS} ${POOL_LIST_JOINS} WHERE p.id = $1`,
    [poolId],
  );
  return rows[0] ?? null;
};

// --- Shortfall job (FR-18b, FR-18c) --------------------------------------------------------------
//
// After its aggregation deadline a waiting order is prompted once; the buyer then has the waiting
// period to answer. A buyer who waits stays counted until wait_until. With no answer by the end of
// the answer period, or at the end of the wait, the order expires.

const ANSWER_BY = `(o.aggregation_deadline_at + make_interval(
              hours => (s.settings_used #>> '{aggregation_wait_hours,value}')::int))`;

const SHORTFALL_ENDED = `((o.shortfall_choice = 'wait' AND o.wait_until <= now())
          OR (o.shortfall_choice IS NULL AND ${ANSWER_BY} <= now()))`;

// The prompt notification is the record that the buyer was asked; `index` is the parameter that
// carries its type.
const notPrompted = (index) => `(o.shortfall_choice IS NULL
          AND NOT EXISTS (SELECT 1 FROM notifications n
                           WHERE n.user_id = o.buyer_id AND n.type = $${index}
                             AND n.entity_type = 'order' AND n.entity_id = o.id::text))`;

const SHORTFALL_PROMPT = AGGREGATION_ORDER_NOTIFICATIONS.shortfall;

const PAST_DEADLINE = `o.order_status = 'awaiting_aggregation' AND o.aggregation_deadline_at <= now()`;

// Pools another run holds are skipped. Every selected pool has all its due work done in the same
// transaction, so it does not match again.
export const lockPoolsWithShortfallWork = async (client, limit) => {
  const { rows } = await client.query(
    `SELECT p.id
       FROM aggregation_pools p
      WHERE p.status = 'collecting'
        AND EXISTS (SELECT 1
                      FROM orders o
                      JOIN order_snapshots s ON s.id = o.current_snapshot_id
                     WHERE o.aggregation_pool_id = p.id AND ${PAST_DEADLINE}
                       AND (${SHORTFALL_ENDED} OR ${notPrompted(2)}))
      ORDER BY p.deadline_at, p.id
      LIMIT $1
        FOR UPDATE OF p SKIP LOCKED`,
    [limit, SHORTFALL_PROMPT],
  );
  return rows.map((row) => row.id);
};

// Call with the pool locked. Conditional on the status, so a second run changes nothing.
export const expireShortfallOrders = async (client, poolId) => {
  const { rows } = await client.query(
    `UPDATE orders o
        SET order_status = 'expired'
       FROM order_snapshots s
      WHERE o.aggregation_pool_id = $1 AND s.id = o.current_snapshot_id
        AND ${PAST_DEADLINE} AND ${SHORTFALL_ENDED}
     RETURNING o.id, o.order_number, o.buyer_id, o.farmer_id, o.shortfall_choice`,
    [poolId],
  );
  return rows;
};

export const lockUnpromptedShortfallOrders = async (client, poolId) => {
  const { rows } = await client.query(
    `SELECT o.id, o.order_number, o.buyer_id, o.farmer_id, ${ANSWER_BY} AS answer_by
       FROM orders o
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
      WHERE o.aggregation_pool_id = $1 AND ${PAST_DEADLINE} AND ${notPrompted(2)}
      ORDER BY o.id
        FOR UPDATE OF o`,
    [poolId, SHORTFALL_PROMPT],
  );
  return rows;
};
