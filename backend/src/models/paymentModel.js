import { START_GRACE_MINUTES } from '../config/payments.js';
import { scopeFilter, scopeValue } from './orderModel.js';

// FR-23, FR-24, FR-40g. A payment belongs to its order: party queries join the order and filter by
// its buyer. Writes act on a payment whose order the caller has already locked (paymentService.js),
// in the order: aggregation pool, order, payment, listing. No card or wallet details exist anywhere
// (FR-40f); raw_verification holds only what the gateway said about the transaction.

// What a buyer may see: no raw gateway data.
const PAYMENT_COLUMNS = `p.id, p.order_id, p.attempt_no, p.gateway, p.merchant_ref, p.provider_txn_id,
         p.amount, p.currency, p.status, p.is_late, p.late_resolution, p.initiated_at,
         p.verified_at, p.updated_at`;

const STAFF_COLUMNS = `${PAYMENT_COLUMNS}, p.raw_verification`;

// The same, unqualified, for RETURNING.
const RETURNED_COLUMNS = `id, order_id, attempt_no, gateway, merchant_ref, provider_txn_id, amount, currency,
         status, is_late, late_resolution, initiated_at, verified_at, updated_at`;

// FR-24c: the attempt the gateway has not answered for yet, if any. At most one per order
// (partial unique index). `start_stale` is true when it never reached the gateway.
export const findOpenPayment = async (client, scope, orderId) => {
  const { rows } = await client.query(
    `SELECT ${PAYMENT_COLUMNS},
            p.status = 'initiated'
              AND p.initiated_at < now() - make_interval(mins => $3::int) AS start_stale
       FROM payments p
       JOIN orders o ON o.id = p.order_id
      WHERE p.order_id = $1 AND ${scopeFilter(2)} AND p.status IN ('initiated', 'pending')`,
    [orderId, scopeValue(scope), START_GRACE_MINUTES],
  );
  return rows[0] ?? null;
};

// FR-24, decision 5: what is still owed on the current terms. Counted are the successful payments
// that stayed with the order; a late one waiting for a refund does not count. Call with the order
// locked, so the answer cannot change before the payment row is written.
export const findAmountDue = async (client, scope, orderId) => {
  const { rows } = await client.query(
    `SELECT (s.total_payable - coalesce(paid.total, 0))::numeric(14,2)::text AS due,
            s.total_payable - coalesce(paid.total, 0) > 0 AS is_due
       FROM orders o
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
       LEFT JOIN LATERAL (
         SELECT sum(p.amount) AS total
           FROM payments p
          WHERE p.order_id = o.id AND p.status = 'succeeded'
            AND (p.late_resolution IS NULL OR p.late_resolution = 'reinstated')
       ) paid ON true
      WHERE o.id = $1 AND ${scopeFilter(2)}`,
    [orderId, scopeValue(scope)],
  );
  return rows[0] ?? null;
};

// Under the order lock, so two requests never take the same number.
export const nextAttemptNo = async (client, scope, orderId) => {
  const { rows } = await client.query(
    `SELECT coalesce(max(p.attempt_no), 0) + 1 AS attempt_no
       FROM orders o
       LEFT JOIN payments p ON p.order_id = o.id
      WHERE o.id = $1 AND ${scopeFilter(2)}`,
    [orderId, scopeValue(scope)],
  );
  return rows[0].attempt_no;
};

// The amount is the server's (FR-19c, FR-23d); the reference is the order number and attempt, so
// support can read it off any provider statement.
export const insertPayment = async (client, { orderId, attemptNo, gateway, merchantRef, amount }) => {
  const { rows } = await client.query(
    `INSERT INTO payments (order_id, attempt_no, gateway, merchant_ref, amount)
     VALUES ($1, $2, $3, $4, $5::numeric)
     RETURNING ${RETURNED_COLUMNS}`,
    [orderId, attemptNo, gateway, merchantRef, amount],
  );
  return rows[0];
};

// The order a payment belongs to, read before locking the order. Payments are the buyer's: a
// party scope finds only the buyer's own.
export const findPaymentOrderId = async (client, scope, paymentId) => {
  const { rows } = await client.query(
    `SELECT p.order_id
       FROM payments p
       JOIN orders o ON o.id = p.order_id
      WHERE p.id = $1 AND ($2::uuid IS NULL OR o.buyer_id = $2)`,
    [paymentId, scopeValue(scope)],
  );
  return rows[0]?.order_id ?? null;
};

// Webhooks select the payment by the verified reference (CLAUDE.md, jobs and webhooks).
export const findPaymentByReference = async (client, gateway, merchantRef) => {
  const { rows } = await client.query(
    'SELECT id, order_id FROM payments WHERE merchant_ref = $1 AND gateway = $2',
    [merchantRef, gateway],
  );
  return rows[0] ?? null;
};

// Call after the order is locked (lock order: order, then payment).
export const lockPayment = async (client, orderId, paymentId) => {
  const { rows } = await client.query(
    `SELECT ${PAYMENT_COLUMNS},
            p.status = 'initiated'
              AND p.initiated_at < now() - make_interval(mins => $3::int) AS start_stale
       FROM payments p
      WHERE p.id = $2 AND p.order_id = $1
        FOR UPDATE`,
    [orderId, paymentId, START_GRACE_MINUTES],
  );
  return rows[0] ?? null;
};

// The gateway accepted the attempt. Conditional, so a retry that closed it meanwhile wins.
export const markPaymentStarted = async (client, orderId, paymentId) => {
  const { rows } = await client.query(
    `UPDATE payments SET status = 'pending'
      WHERE id = $2 AND order_id = $1 AND status = 'initiated'
     RETURNING ${RETURNED_COLUMNS}`,
    [orderId, paymentId],
  );
  return rows[0] ?? null;
};

// An open attempt ends without money: the gateway said so, or never took it.
export const closePayment = async (client, orderId, paymentId, { status, raw }) => {
  const { rowCount } = await client.query(
    `UPDATE payments SET status = $3::payment_txn_status, raw_verification = $4::jsonb
      WHERE id = $2 AND order_id = $1 AND status IN ('initiated', 'pending')`,
    [orderId, paymentId, status, JSON.stringify(raw)],
  );
  return rowCount > 0;
};

// FR-24a, FR-24b. The provider transaction id is unique, so one provider payment is applied to one
// attempt at most. A closed attempt can still succeed: the provider is the source of truth.
export const markPaymentSucceeded = async (
  client,
  orderId,
  paymentId,
  { providerTxnId, raw, isLate, lateResolution },
) => {
  const { rowCount } = await client.query(
    `UPDATE payments
        SET status = 'succeeded', provider_txn_id = $3, verified_at = now(),
            raw_verification = $4::jsonb, is_late = $5, late_resolution = $6
      WHERE id = $2 AND order_id = $1 AND status <> 'succeeded'`,
    [orderId, paymentId, providerTxnId, JSON.stringify(raw), isLate, lateResolution],
  );
  return rowCount > 0;
};

export const setLateResolution = async (client, orderId, paymentId, { from, to }) => {
  const { rowCount } = await client.query(
    `UPDATE payments SET late_resolution = $4
      WHERE id = $2 AND order_id = $1 AND is_late AND late_resolution = $3`,
    [orderId, paymentId, from, to],
  );
  return rowCount > 0;
};

// FR-25c: what can still be refunded on each successful payment of the order, largest first.
// Every refund is written under the order lock, so call with the order locked: the sums then
// cannot change before the refund row is written. A late payment waiting for its refund counts
// too; only `keptOnly` leaves out the ones that never stayed with the order.
export const findRefundablePayments = async (client, orderId, { paymentId = null, keptOnly }) => {
  const { rows } = await client.query(
    `SELECT p.id, p.attempt_no, p.amount::text AS amount, p.is_late, p.late_resolution,
            (p.amount - coalesce(sum(r.amount) FILTER (WHERE r.status <> 'failed'), 0))
              ::numeric(14,2)::text AS refundable
       FROM payments p
       LEFT JOIN refunds r ON r.payment_id = p.id
      WHERE p.order_id = $1 AND p.status = 'succeeded'
        AND ($2::uuid IS NULL OR p.id = $2)
        AND (NOT $3::boolean OR p.late_resolution IS NULL OR p.late_resolution = 'reinstated')
      GROUP BY p.id
      ORDER BY p.amount - coalesce(sum(r.amount) FILTER (WHERE r.status <> 'failed'), 0) DESC,
               p.attempt_no`,
    [orderId, paymentId, keptOnly],
  );
  return rows;
};

// FR-25c: a refund against this payment that is not failed (step 17).
export const hasLiveRefund = async (client, paymentId) => {
  const { rows } = await client.query(
    `SELECT EXISTS (SELECT 1 FROM refunds WHERE payment_id = $1 AND status <> 'failed') AS found`,
    [paymentId],
  );
  return rows[0].found;
};

// --- Reads --------------------------------------------------------------------------------------

export const findBuyerPayment = async (client, buyerId, paymentId) => {
  const { rows } = await client.query(
    `SELECT ${PAYMENT_COLUMNS}
       FROM payments p
       JOIN orders o ON o.id = p.order_id
      WHERE p.id = $2 AND o.buyer_id = $1`,
    [buyerId, paymentId],
  );
  return rows[0] ?? null;
};

// FR-21b, FR-35b: newest attempt first.
export const countOrderPayments = async (client, orderId) => {
  const { rows } = await client.query(
    'SELECT count(*)::int AS total FROM payments WHERE order_id = $1',
    [orderId],
  );
  return rows[0].total;
};

// The buyer's own order only: the join filters by buyer.
export const findBuyerOrderPayments = async (client, buyerId, orderId, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${PAYMENT_COLUMNS}
       FROM payments p
       JOIN orders o ON o.id = p.order_id
      WHERE p.order_id = $2 AND o.buyer_id = $1
      ORDER BY p.attempt_no DESC, p.id
      LIMIT $3 OFFSET $4`,
    [buyerId, orderId, limit, offset],
  );
  return rows;
};

// Reconciliation staff (the route requires `reconciliation`) see what the gateway said.
export const findOrderPaymentsForStaff = async (client, orderId, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${STAFF_COLUMNS}
       FROM payments p
      WHERE p.order_id = $1
      ORDER BY p.attempt_no DESC, p.id
      LIMIT $2 OFFSET $3`,
    [orderId, limit, offset],
  );
  return rows;
};

// FR-24d, FR-35c: late payments, with what is needed to decide: the order's state, how much it
// needs and how much its listing has now. Staff only (the route requires `refunds`).
const LATE_FILTER = 'p.is_late AND ($1::text IS NULL OR p.late_resolution = $1)';

export const countLatePayments = async (client, { resolution }) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM payments p WHERE ${LATE_FILTER}`,
    [resolution],
  );
  return rows[0].total;
};

export const findLatePayments = async (client, { resolution }, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT p.id, p.order_id, o.order_number, p.attempt_no, p.merchant_ref, p.provider_txn_id,
            p.amount, p.currency, p.status, p.late_resolution, p.initiated_at, p.verified_at,
            o.order_status, o.payment_status, o.buyer_id, o.farmer_id, o.listing_id,
            s.quantity, s.unit_code, l.status AS listing_status,
            l.available_quantity AS listing_available_quantity
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
       LEFT JOIN listings l ON l.id = o.listing_id
      WHERE ${LATE_FILTER}
      ORDER BY p.verified_at DESC NULLS LAST, p.id
      LIMIT $2 OFFSET $3`,
    [resolution, limit, offset],
  );
  return rows;
};

export const findLatePaymentById = async (client, paymentId) => {
  const { rows } = await client.query(
    `SELECT p.id, p.order_id, o.order_number, p.attempt_no, p.merchant_ref, p.provider_txn_id,
            p.amount, p.currency, p.status, p.is_late, p.late_resolution, p.verified_at,
            o.order_status, o.payment_status
       FROM payments p
       JOIN orders o ON o.id = p.order_id
      WHERE p.id = $1`,
    [paymentId],
  );
  return rows[0] ?? null;
};
