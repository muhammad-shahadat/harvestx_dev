import { scopeFilter, scopeValue } from './orderModel.js';

// FR-20e to FR-20g. A reservation belongs to its order: every query joins the order and filters
// there. Stock moves and the ledger row are written in the same statement as the reservation.

// FR-20f: one conditional statement takes the order's quantity from the listing. A parallel
// accept of another order waits on the listing row and then finds too little stock, so the first
// accept wins and stock never goes below zero. Call after the order moved to awaiting_payment or
// awaiting_aggregation: the hold lasts for the payment period, or until the aggregation deadline
// (FR-20e). Returns null when nothing was reserved.
export const reserveOrderStock = async (client, partyId, orderId) => {
  const { rows } = await client.query(
    `WITH taken AS (
       UPDATE listings l
          SET available_quantity = l.available_quantity - s.quantity
         FROM orders o
         JOIN order_snapshots s ON s.id = o.current_snapshot_id
        WHERE o.id = $1 AND (o.buyer_id = $2 OR o.farmer_id = $2)
          AND l.id = o.listing_id AND l.farmer_id = o.farmer_id
          AND l.status NOT IN ('archived', 'removed')
          AND l.available_quantity >= s.quantity
       RETURNING l.id AS listing_id, o.id AS order_id, s.quantity, s.quantity_kg,
                 coalesce(o.payment_deadline_at, o.aggregation_deadline_at) AS expires_at
     ),
     reserved AS (
       INSERT INTO stock_reservations (order_id, listing_id, quantity, quantity_kg, expires_at)
       SELECT order_id, listing_id, quantity, quantity_kg, expires_at FROM taken
       RETURNING id
     ),
     moved AS (
       INSERT INTO listing_stock_movements (listing_id, delta, reason, order_id, actor_id)
       SELECT listing_id, -quantity, 'reserve', order_id, $2 FROM taken
     )
     SELECT id FROM reserved`,
    [orderId, partyId],
  );
  return rows[0]?.id ?? null;
};

// The order's listing as it is now: why a reservation failed, or whether a proposal fits.
export const findOrderListing = async (client, partyId, orderId) => {
  const { rows } = await client.query(
    `SELECT l.status, l.available_quantity, l.availability_date
       FROM orders o
       JOIN listings l ON l.id = o.listing_id AND l.farmer_id = o.farmer_id
      WHERE o.id = $1 AND (o.buyer_id = $2 OR o.farmer_id = $2)`,
    [orderId, partyId],
  );
  return rows[0] ?? null;
};

// FR-20g, FR-9i: the active hold goes back to the listing and the ledger records it. An order with
// no active reservation (never accepted) changes nothing. `actorId` is null for jobs.
export const releaseOrderReservation = async (client, scope, orderId, { reason, actorId }) => {
  const { rows } = await client.query(
    `WITH released AS (
       UPDATE stock_reservations r
          SET status = 'released', released_at = now(), release_reason = $3
         FROM orders o
        WHERE r.order_id = $1 AND o.id = r.order_id AND ${scopeFilter(2)}
          AND r.status = 'active'
       RETURNING r.order_id, r.listing_id, r.quantity
     ),
     restored AS (
       UPDATE listings l
          SET available_quantity = l.available_quantity + rel.quantity
         FROM released rel
        WHERE l.id = rel.listing_id
     ),
     moved AS (
       INSERT INTO listing_stock_movements (listing_id, delta, reason, order_id, actor_id)
       SELECT listing_id, quantity, 'release', order_id, $4::uuid FROM released
     )
     SELECT listing_id, quantity FROM released`,
    [orderId, scopeValue(scope), reason, actorId],
  );
  return rows[0] ?? null;
};

// FR-22c: a paid order cancelled before pickup gives its stock back. Its hold was consumed at
// payment, so this releases a consumed hold as well as an active one. Staff only (the routes
// require a permission); call with the order locked.
export const releasePaidOrderReservation = async (client, orderId, { reason, actorId }) => {
  const { rows } = await client.query(
    `WITH released AS (
       UPDATE stock_reservations r
          SET status = 'released', released_at = now(), release_reason = $2, expires_at = NULL
        WHERE r.order_id = $1 AND r.status IN ('active', 'consumed')
       RETURNING r.order_id, r.listing_id, r.quantity
     ),
     restored AS (
       UPDATE listings l
          SET available_quantity = l.available_quantity + rel.quantity
         FROM released rel
        WHERE l.id = rel.listing_id
     ),
     moved AS (
       INSERT INTO listing_stock_movements (listing_id, delta, reason, order_id, actor_id)
       SELECT listing_id, quantity, 'release', order_id, $3::uuid FROM released
     )
     SELECT listing_id, quantity FROM released`,
    [orderId, reason, actorId],
  );
  return rows[0] ?? null;
};

// FR-20e, FR-18c: how long a pooled order's hold lasts follows the order. A waiting buyer's hold
// lasts until wait_until; after the deadline prompt, until the end of the answer period.
export const syncReservationExpiry = async (client, scope, orderId) => {
  await client.query(
    `UPDATE stock_reservations r
        SET expires_at = CASE
              WHEN o.order_status = 'awaiting_payment' THEN o.payment_deadline_at
              WHEN o.wait_until IS NOT NULL THEN o.wait_until
              WHEN o.aggregation_deadline_at <= now() THEN o.aggregation_deadline_at
                + make_interval(hours => (s.settings_used #>> '{aggregation_wait_hours,value}')::int)
              ELSE o.aggregation_deadline_at
            END,
            updated_at = now()
       FROM orders o
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
      WHERE r.order_id = $1 AND o.id = r.order_id AND ${scopeFilter(2)} AND r.status = 'active'`,
    [orderId, scopeValue(scope)],
  );
};

// FR-24d: a late payment takes the stock again. The same conditional statement as
// reserveOrderStock, for staff and the gateway (STAFF_SCOPE, no acting user) or a party. The hold
// is consumed in the same transaction, so it has no expiry.
export const reserveOrderStockInScope = async (client, scope, orderId, { actorId }) => {
  const { rows } = await client.query(
    `WITH taken AS (
       UPDATE listings l
          SET available_quantity = l.available_quantity - s.quantity
         FROM orders o
         JOIN order_snapshots s ON s.id = o.current_snapshot_id
        WHERE o.id = $1 AND ${scopeFilter(2)}
          AND l.id = o.listing_id AND l.farmer_id = o.farmer_id
          AND l.status NOT IN ('archived', 'removed')
          AND l.available_quantity >= s.quantity
       RETURNING l.id AS listing_id, o.id AS order_id, s.quantity, s.quantity_kg
     ),
     reserved AS (
       INSERT INTO stock_reservations (order_id, listing_id, quantity, quantity_kg)
       SELECT order_id, listing_id, quantity, quantity_kg FROM taken
       RETURNING id
     ),
     moved AS (
       INSERT INTO listing_stock_movements (listing_id, delta, reason, order_id, actor_id)
       SELECT listing_id, -quantity, 'reserve', order_id, $3::uuid FROM taken
     )
     SELECT id FROM reserved`,
    [orderId, scopeValue(scope), actorId],
  );
  return rows[0]?.id ?? null;
};

// FR-20e, FR-23a: once paid, the held stock is the buyer's. It stays off the listing and no job
// releases it any more.
export const consumeOrderReservation = async (client, scope, orderId) => {
  const { rowCount } = await client.query(
    `UPDATE stock_reservations r
        SET status = 'consumed', expires_at = NULL
       FROM orders o
      WHERE r.order_id = $1 AND o.id = r.order_id AND ${scopeFilter(2)} AND r.status = 'active'`,
    [orderId, scopeValue(scope)],
  );
  return rowCount > 0;
};

// FR-28e: goods beyond the order left the farm with the operator and ship to the buyer, so they
// come off the listing. The farmer handed them over, but the listing may show less than that, so
// at most what it shows is taken: stock never goes below zero. Two statements, so the amount taken
// is the one read under the lock. Call with the order locked (lock order: order, then listing).
// Returns the quantity taken, or null when there was nothing to take.
export const takeExcessStock = async (client, scope, orderId, { quantity, reason, actorId }) => {
  const { rows } = await client.query(
    `SELECT l.id, least($3::numeric, l.available_quantity)::text AS take
       FROM orders o
       JOIN listings l ON l.id = o.listing_id AND l.farmer_id = o.farmer_id
      WHERE o.id = $1 AND ${scopeFilter(2)} AND l.available_quantity > 0
        FOR UPDATE OF l`,
    [orderId, scopeValue(scope), quantity],
  );
  const target = rows[0];
  if (!target) {
    return null;
  }
  await client.query(
    `WITH taken AS (
       UPDATE listings SET available_quantity = available_quantity - $2::numeric
        WHERE id = $1
       RETURNING id
     )
     INSERT INTO listing_stock_movements (listing_id, delta, reason, order_id, actor_id)
     SELECT id, -$2::numeric, $3, $4, $5::uuid FROM taken`,
    [target.id, target.take, reason, orderId, actorId],
  );
  return target.take;
};
