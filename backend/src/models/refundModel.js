// FR-25, FR-40g. A refund belongs to its order and its payment. Buyer reads join the order and
// filter by its buyer; staff queries have no owner filter because the routes require `refunds`.
// Writes act on rows whose order the caller has already locked (refundService.js), in the order:
// order, payment, refund, settlement. The cap trigger (schema_extras.sql) locks the payment too.

const STAFF_COLUMNS = `r.id, r.order_id, o.order_number, r.payment_id, p.merchant_ref, p.attempt_no,
         p.amount AS payment_amount, r.amount, r.currency, r.reason, r.category,
         r.affects_product_value, r.complaint_id, r.cancellation_request_id, r.status,
         r.provider_refund_ref, r.requested_by, r.approved_by, r.processed_at, r.failure_reason,
         r.created_at, r.updated_at`;

const STAFF_JOINS = `FROM refunds r
       JOIN orders o   ON o.id = r.order_id
       JOIN payments p ON p.id = r.payment_id`;

// What the buyer may see: no staff ids and no internal flags.
const BUYER_COLUMNS = `r.id, r.order_id, r.payment_id, r.amount, r.currency, r.reason, r.category,
         r.status, r.provider_refund_ref, r.processed_at, r.failure_reason, r.created_at,
         r.updated_at`;

export const insertRefund = async (
  client,
  {
    paymentId,
    orderId,
    amount,
    reason,
    category,
    affectsProductValue,
    cancellationRequestId = null,
    complaintId = null,
    requestedBy,
  },
) => {
  const { rows } = await client.query(
    `INSERT INTO refunds (payment_id, order_id, amount, reason, category, affects_product_value,
                          cancellation_request_id, requested_by, complaint_id)
     VALUES ($1, $2, $3::numeric, $4, $5, $6, $7, $8, $9)
     RETURNING id`,
    [
      paymentId,
      orderId,
      amount,
      reason,
      category,
      affectsProductValue,
      cancellationRequestId,
      requestedBy,
      complaintId,
    ],
  );
  return rows[0];
};

// The order a refund belongs to, read before the order is locked.
export const findRefundOrderId = async (client, refundId) => {
  const { rows } = await client.query('SELECT order_id FROM refunds WHERE id = $1', [refundId]);
  return rows[0]?.order_id ?? null;
};

// Call after the order is locked.
export const lockRefund = async (client, orderId, refundId) => {
  const { rows } = await client.query(
    `SELECT r.id, r.order_id, r.payment_id, r.amount::text AS amount, r.currency, r.category,
            r.affects_product_value, r.status
       FROM refunds r
      WHERE r.id = $2 AND r.order_id = $1
        FOR UPDATE`,
    [orderId, refundId],
  );
  return rows[0] ?? null;
};

// FR-25d. Every change is conditional on the status the caller saw, so it lands once.
export const markRefundApproved = async (client, refundId, approvedBy) => {
  const { rowCount } = await client.query(
    `UPDATE refunds SET status = 'approved', approved_by = $2
      WHERE id = $1 AND status = 'requested'`,
    [refundId, approvedBy],
  );
  return rowCount > 0;
};

export const markRefundProcessed = async (client, refundId, providerRefundRef) => {
  const { rowCount } = await client.query(
    `UPDATE refunds SET status = 'processed', processed_at = now(), provider_refund_ref = $2
      WHERE id = $1 AND status = 'approved'`,
    [refundId, providerRefundRef],
  );
  return rowCount > 0;
};

export const markRefundFailed = async (client, refundId, failureReason) => {
  const { rowCount } = await client.query(
    `UPDATE refunds SET status = 'failed', failure_reason = $2
      WHERE id = $1 AND status = 'approved'`,
    [refundId, failureReason],
  );
  return rowCount > 0;
};

// What the gateway needs to refund, and the state the caller checks first. Staff only.
export const findRefundForProcessing = async (client, refundId) => {
  const { rows } = await client.query(
    `SELECT r.id, r.order_id, r.status, r.amount::text AS amount, r.currency, p.gateway,
            p.merchant_ref, p.provider_txn_id
       FROM refunds r
       JOIN payments p ON p.id = r.payment_id
      WHERE r.id = $1`,
    [refundId],
  );
  return rows[0] ?? null;
};

// FR-24d: a late payment is fully refunded once its processed refunds add up to the amount paid.
export const isPaymentFullyRefunded = async (client, paymentId) => {
  const { rows } = await client.query(
    `SELECT coalesce(sum(r.amount), 0) >= p.amount AS done
       FROM payments p
       LEFT JOIN refunds r ON r.payment_id = p.id AND r.status = 'processed'
      WHERE p.id = $1
      GROUP BY p.amount`,
    [paymentId],
  );
  return rows[0]?.done ?? false;
};

// --- Reads --------------------------------------------------------------------------------------

export const findRefundForStaff = async (client, refundId) => {
  const { rows } = await client.query(
    `SELECT ${STAFF_COLUMNS} ${STAFF_JOINS} WHERE r.id = $1`,
    [refundId],
  );
  return rows[0] ?? null;
};

// FR-25d, FR-35c. Newest first.
const STAFF_FILTER = `($1::refund_status IS NULL OR r.status = $1)
        AND ($2::text IS NULL OR r.category = $2)
        AND ($3::uuid IS NULL OR r.order_id = $3)`;

const staffFilterValues = ({ status, category, orderId }) => [status, category, orderId];

export const countRefundsForStaff = async (client, filter) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM refunds r WHERE ${STAFF_FILTER}`,
    staffFilterValues(filter),
  );
  return rows[0].total;
};

export const findRefundsForStaff = async (client, filter, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${STAFF_COLUMNS}
       ${STAFF_JOINS}
      WHERE ${STAFF_FILTER}
      ORDER BY r.created_at DESC, r.id
      LIMIT $4 OFFSET $5`,
    [...staffFilterValues(filter), limit, offset],
  );
  return rows;
};

// FR-25d, FR-40g: the buyer's own order only; the join filters by buyer.
export const countBuyerOrderRefunds = async (client, buyerId, orderId) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total
       FROM refunds r
       JOIN orders o ON o.id = r.order_id
      WHERE r.order_id = $2 AND o.buyer_id = $1`,
    [buyerId, orderId],
  );
  return rows[0].total;
};

export const findBuyerOrderRefunds = async (client, buyerId, orderId, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${BUYER_COLUMNS}
       FROM refunds r
       JOIN orders o ON o.id = r.order_id
      WHERE r.order_id = $2 AND o.buyer_id = $1
      ORDER BY r.created_at DESC, r.id
      LIMIT $3 OFFSET $4`,
    [buyerId, orderId, limit, offset],
  );
  return rows;
};

// FR-30f: a full refund of what each payment still holds. Up to `productCap` of it, taken from
// the largest payment first, counts against the product value; the rest (delivery and platform
// charges, and the commission) is not deducted from the farmer (FR-31e).
export const splitFullRefund = async (client, payments, productCap) => {
  const { rows } = await client.query(
    `WITH held AS (
       SELECT t.payment_id, t.refundable, t.ord,
              coalesce(sum(t.refundable) OVER (ORDER BY t.ord
                         ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS before
         FROM unnest($1::uuid[], $2::numeric[]) WITH ORDINALITY AS t(payment_id, refundable, ord)
     ),
     parts AS (
       SELECT payment_id, refundable, ord,
              least(refundable, greatest($3::numeric - before, 0)) AS product
         FROM held
     )
     SELECT p.payment_id, x.amount::numeric(14,2)::text AS amount, x.affects_product_value
       FROM parts p
      CROSS JOIN LATERAL (VALUES (p.product, true), (p.refundable - p.product, false))
              AS x(amount, affects_product_value)
      WHERE x.amount > 0
      ORDER BY p.ord, x.affects_product_value DESC`,
    [payments.map((p) => p.id), payments.map((p) => p.refundable), productCap],
  );
  return rows;
};
