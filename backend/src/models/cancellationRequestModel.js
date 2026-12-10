// FR-22b, FR-22c, FR-40g. A cancellation request belongs to its order. Parties write it through
// their own locked order (cancellationRequestService.js); the staff queries have no owner filter
// because the routes require `refunds`. Lock order: the order's pool, the order, then the request.

const STAFF_COLUMNS = `c.id, c.order_id, o.order_number, c.requested_by,
         CASE WHEN c.requested_by = o.buyer_id THEN 'buyer'
              WHEN c.requested_by = o.farmer_id THEN 'farmer'
              ELSE 'staff' END AS requested_by_role,
         c.reason, c.order_stage, c.status, c.decided_by, c.decided_at, c.decision_note,
         c.refund_id, c.created_at, c.updated_at, o.buyer_id, o.farmer_id,
         o.order_status, o.payment_status, o.delivery_status, o.refund_total,
         s.total_payable, s.paid_total`;

// The paid total is what the order holds now, so the administrator can pick a refund amount.
const STAFF_JOINS = `FROM cancellation_requests c
       JOIN orders o ON o.id = c.order_id
       JOIN order_snapshots s0 ON s0.id = o.current_snapshot_id
       CROSS JOIN LATERAL (
         SELECT s0.total_payable,
                (SELECT coalesce(sum(p.amount), 0)::numeric(14,2)
                   FROM payments p
                  WHERE p.order_id = o.id AND p.status = 'succeeded'
                    AND (p.late_resolution IS NULL OR p.late_resolution = 'reinstated'))
                  AS paid_total
       ) s`;

export const insertCancellationRequest = async (
  client,
  { orderId, requestedBy, reason, orderStage },
) => {
  const { rows } = await client.query(
    `INSERT INTO cancellation_requests (order_id, requested_by, reason, order_stage)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [orderId, requestedBy, reason, orderStage],
  );
  return rows[0];
};

// FR-2f, FR-36e: staff cancelling a paid order decide at once, so the request is born approved.
export const insertDecidedCancellationRequest = async (
  client,
  { orderId, staffId, reason, orderStage },
) => {
  const { rows } = await client.query(
    `INSERT INTO cancellation_requests (order_id, requested_by, reason, order_stage, status,
                                        decided_by, decided_at, decision_note)
     VALUES ($1, $2, $3, $4, 'approved', $2, now(), $3)
     RETURNING id`,
    [orderId, staffId, reason, orderStage],
  );
  return rows[0];
};

// The order a request belongs to, read before the order is locked.
export const findCancellationRequestOrderId = async (client, requestId) => {
  const { rows } = await client.query(
    'SELECT order_id FROM cancellation_requests WHERE id = $1',
    [requestId],
  );
  return rows[0]?.order_id ?? null;
};

// Call after the order is locked.
export const lockCancellationRequest = async (client, orderId, requestId) => {
  const { rows } = await client.query(
    `SELECT id, order_id, requested_by, reason, order_stage, status
       FROM cancellation_requests
      WHERE id = $2 AND order_id = $1
        FOR UPDATE`,
    [orderId, requestId],
  );
  return rows[0] ?? null;
};

// FR-22c. Conditional on the request still waiting, so it is decided once.
export const decideCancellationRequest = async (
  client,
  requestId,
  { status, decidedBy, note, refundId = null },
) => {
  const { rowCount } = await client.query(
    `UPDATE cancellation_requests
        SET status = $2, decided_by = $3, decided_at = now(), decision_note = $4, refund_id = $5
      WHERE id = $1 AND status = 'pending'`,
    [requestId, status, decidedBy, note, refundId],
  );
  return rowCount > 0;
};

export const linkCancellationRefund = async (client, requestId, refundId) => {
  await client.query(
    'UPDATE cancellation_requests SET refund_id = $2 WHERE id = $1 AND refund_id IS NULL',
    [requestId, refundId],
  );
};

// --- Reads --------------------------------------------------------------------------------------

// What the requesting party sees of their own request.
export const findPartyCancellationRequest = async (client, userId, requestId) => {
  const { rows } = await client.query(
    `SELECT c.id, c.order_id, c.reason, c.order_stage, c.status, c.decided_at, c.decision_note,
            c.refund_id, c.created_at
       FROM cancellation_requests c
       JOIN orders o ON o.id = c.order_id
      WHERE c.id = $2 AND (o.buyer_id = $1 OR o.farmer_id = $1)`,
    [userId, requestId],
  );
  return rows[0] ?? null;
};

export const findCancellationRequestForStaff = async (client, requestId) => {
  const { rows } = await client.query(
    `SELECT ${STAFF_COLUMNS} ${STAFF_JOINS} WHERE c.id = $1`,
    [requestId],
  );
  return rows[0] ?? null;
};

// FR-22c: the queue, oldest first, as it is worked.
const STAFF_FILTER = 'c.status = $1';

export const countCancellationRequests = async (client, { status }) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM cancellation_requests c WHERE ${STAFF_FILTER}`,
    [status],
  );
  return rows[0].total;
};

export const findCancellationRequests = async (client, { status }, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${STAFF_COLUMNS}
       ${STAFF_JOINS}
      WHERE ${STAFF_FILTER}
      ORDER BY c.created_at, c.id
      LIMIT $2 OFFSET $3`,
    [status, limit, offset],
  );
  return rows;
};
