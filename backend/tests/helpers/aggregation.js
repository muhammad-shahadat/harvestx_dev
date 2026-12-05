import { query } from './auth.js';
import { as } from './data.js';
import { act } from './orders.js';

// Step 14: district totals. One pool per district and crop is open at a time, and the order tests
// share their district, so every test starts and ends with no active threshold and no open pool
// for its district and crop. Pools stay (orders point at them); they are only closed. Thresholds
// are deleted by the cleanup that tracks their admin (see setThreshold).
export const resetAggregation = async (districtId, cropId) => {
  await query(
    `UPDATE aggregation_thresholds SET is_active = false, deactivated_at = now()
      WHERE district_id = $1 AND crop_id = $2 AND is_active`,
    [districtId, cropId],
  );
  await query(
    `UPDATE aggregation_pools SET status = 'closed', closed_at = now(), updated_at = now()
      WHERE district_id = $1 AND crop_id = $2 AND status IN ('collecting', 'reached')`,
    [districtId, cropId],
  );
};

// Through the API, as an administrator with `settings`.
export const setThreshold = async (admin, districtId, cropId, minKg) => {
  const res = await as(admin, 'post', '/admin/aggregation-thresholds').send({
    district_id: districtId,
    crop_id: cropId,
    min_kg: minKg,
  });
  if (res.status !== 201) {
    throw new Error(`Threshold was not set: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.payload;
};

export const acceptAs = (farmer, orderId, versions) =>
  act(farmer, orderId, 'accept', { policy_versions: versions });

export const aggregationOf = async (orderId) => {
  const [row] = await query(
    `SELECT o.order_status, o.payment_status, o.aggregation_pool_id, o.counted_kg, o.counted_at,
            o.aggregation_deadline_at, o.shortfall_choice, o.wait_until, o.payment_deadline_at,
            o.confirmed_at, s.quantity_kg
       FROM orders o JOIN order_snapshots s ON s.id = o.current_snapshot_id
      WHERE o.id = $1`,
    [orderId],
  );
  return row;
};

export const poolRow = async (poolId) => {
  const [row] = await query(
    `SELECT id, district_id, crop_id, status, total_kg, deadline_at, reached_at, closed_at,
            closed_by
       FROM aggregation_pools WHERE id = $1`,
    [poolId],
  );
  return row;
};

export const openPoolOf = async (districtId, cropId) => {
  const [row] = await query(
    `SELECT id, status, total_kg FROM aggregation_pools
      WHERE district_id = $1 AND crop_id = $2 AND status IN ('collecting', 'reached')`,
    [districtId, cropId],
  );
  return row ?? null;
};

// Staff notices point at the pool.
export const staffNotices = (userId, type, poolId) =>
  query(
    `SELECT params FROM notifications
      WHERE user_id = $1 AND type = $2 AND entity_type = 'aggregation_pool' AND entity_id = $3`,
    [userId, type, poolId],
  );

// Moves an order's aggregation deadline into the past by `hours`, as if time had passed.
export const passDeadline = (orderId, hours = 1) =>
  query(
    `UPDATE orders SET aggregation_deadline_at = now() - make_interval(hours => $2::int)
      WHERE id = $1`,
    [orderId, hours],
  );

export const shortfallChoice = (user, orderId, choice) =>
  as(user, 'post', `/orders/${orderId}/shortfall-choice`).send({ choice });
