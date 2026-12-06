// FR-30c to FR-30h, FR-40g. A complaint belongs to its order: party queries join the order and
// match its buyer or its farmer (whatever their current role, decision 19); responses and evidence
// join the complaint and filter there. STAFF_SCOPE is only for the routes that require `refunds`.
// Writes act on rows whose order the caller has locked: the order first, then the complaint.
import { scopeFilter, scopeValue } from './orderModel.js';

const FROM = `FROM complaints c
       JOIN orders o          ON o.id = c.order_id
       JOIN order_snapshots s ON s.id = o.current_snapshot_id`;

const COLUMNS = `c.id, c.order_id, o.order_number, c.type, c.description, c.affected_quantity,
         s.unit_code, c.status, c.resolution, c.resolution_reason, c.refund_id, c.resolved_at,
         c.created_at, c.updated_at`;

// The affected quantity may not exceed what was ordered; nothing is inserted if it does.
export const insertComplaint = async (
  client,
  buyerId,
  orderId,
  { type, description, affectedQuantity },
) => {
  const { rows } = await client.query(
    `INSERT INTO complaints (order_id, buyer_id, type, description, affected_quantity)
     SELECT o.id, o.buyer_id, $3::complaint_type, $4, $5::numeric
       FROM orders o
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
      WHERE o.id = $2 AND o.buyer_id = $1 AND $5::numeric <= s.quantity
     RETURNING id`,
    [buyerId, orderId, type, description, affectedQuantity],
  );
  return rows[0]?.id ?? null;
};

// The order of a complaint, read before the order is locked.
export const findComplaintOrderId = async (client, scope, complaintId) => {
  const { rows } = await client.query(
    `SELECT c.order_id
       FROM complaints c
       JOIN orders o ON o.id = c.order_id
      WHERE c.id = $1 AND ${scopeFilter(2)}`,
    [complaintId, scopeValue(scope)],
  );
  return rows[0]?.order_id ?? null;
};

// Call after the order is locked.
export const lockComplaint = async (client, orderId, complaintId) => {
  const { rows } = await client.query(
    `SELECT id, order_id, status
       FROM complaints
      WHERE id = $2 AND order_id = $1
        FOR UPDATE`,
    [orderId, complaintId],
  );
  return rows[0] ?? null;
};

export const insertComplaintResponse = async (
  client,
  { complaintId, authorId, authorRole, body },
) => {
  const { rows } = await client.query(
    `INSERT INTO complaint_responses (complaint_id, author_id, author_role, body)
     VALUES ($1, $2, $3, $4)
     RETURNING id, complaint_id, author_role, body, created_at`,
    [complaintId, authorId, authorRole, body],
  );
  return rows[0];
};

// One of the two ids is set (schema CHECK).
export const insertComplaintAttachment = async (
  client,
  { complaintId = null, responseId = null, attachmentId },
) => {
  await client.query(
    `INSERT INTO complaint_attachments (complaint_id, response_id, attachment_id)
     VALUES ($1, $2, $3)`,
    [complaintId, responseId, attachmentId],
  );
};

// FR-30e: the farmer's first reply.
export const markFarmerResponded = async (client, complaintId) => {
  await client.query(
    `UPDATE complaints SET status = 'farmer_responded' WHERE id = $1 AND status = 'open'`,
    [complaintId],
  );
};

// FR-30f. Conditional, so a complaint is resolved once.
export const markComplaintResolved = async (
  client,
  complaintId,
  { outcome, reason, refundId, resolvedBy },
) => {
  const { rowCount } = await client.query(
    `UPDATE complaints
        SET status = 'resolved', resolution = $2, resolution_reason = $3, refund_id = $4,
            resolved_by = $5, resolved_at = now()
      WHERE id = $1 AND status <> 'resolved'`,
    [complaintId, outcome, reason, refundId, resolvedBy],
  );
  return rowCount > 0;
};

// --- Reads --------------------------------------------------------------------------------------

const PARTY_FILTER = `(o.buyer_id = $1 OR o.farmer_id = $1)
        AND ($2::text IS NULL OR c.status = $2)`;

export const countPartyComplaints = async (client, userId, { status }) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total
       FROM complaints c JOIN orders o ON o.id = c.order_id
      WHERE ${PARTY_FILTER}`,
    [userId, status],
  );
  return rows[0].total;
};

const MY_ROLE = `CASE WHEN o.buyer_id = $1 THEN 'buyer' ELSE 'farmer' END AS my_role`;

export const findPartyComplaints = async (client, userId, { status }, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}, ${MY_ROLE}
       ${FROM}
      WHERE ${PARTY_FILTER}
      ORDER BY c.created_at DESC, c.id
      LIMIT $3 OFFSET $4`,
    [userId, status, limit, offset],
  );
  return rows;
};

export const findPartyComplaint = async (client, userId, complaintId) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}, ${MY_ROLE}
       ${FROM}
      WHERE c.id = $2 AND (o.buyer_id = $1 OR o.farmer_id = $1)`,
    [userId, complaintId],
  );
  return rows[0] ?? null;
};

const STAFF_COLUMNS = `${COLUMNS}, o.buyer_id, o.farmer_id, b.full_name AS buyer_name,
         f.full_name AS farmer_name, c.resolved_by`;

const STAFF_FROM = `${FROM}
       JOIN user_public_profiles b ON b.id = o.buyer_id
       JOIN user_public_profiles f ON f.id = o.farmer_id`;

export const findStaffComplaint = async (client, complaintId) => {
  const { rows } = await client.query(
    `SELECT ${STAFF_COLUMNS} ${STAFF_FROM} WHERE c.id = $1`,
    [complaintId],
  );
  return rows[0] ?? null;
};

// FR-35c: unresolved first, the longest waiting at the top.
const STAFF_FILTER = `($1::text IS NULL OR c.status = $1)
        AND ($2::uuid IS NULL OR c.order_id = $2)`;

export const countStaffComplaints = async (client, { status, orderId }) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM complaints c WHERE ${STAFF_FILTER}`,
    [status, orderId],
  );
  return rows[0].total;
};

export const findStaffComplaints = async (client, { status, orderId }, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${STAFF_COLUMNS}
       ${STAFF_FROM}
      WHERE ${STAFF_FILTER}
      ORDER BY (c.status = 'resolved'), c.created_at, c.id
      LIMIT $3 OFFSET $4`,
    [status, orderId, limit, offset],
  );
  return rows;
};

export const findComplaintResponses = async (client, scope, complaintId) => {
  const { rows } = await client.query(
    `SELECT r.id, r.author_role, r.body, r.created_at
       FROM complaint_responses r
       JOIN complaints c ON c.id = r.complaint_id
       JOIN orders o     ON o.id = c.order_id
      WHERE c.id = $1 AND ${scopeFilter(2)}
      ORDER BY r.created_at, r.id`,
    [complaintId, scopeValue(scope)],
  );
  return rows;
};

// Evidence of the complaint itself and of its responses.
const EVIDENCE_FROM = `FROM complaint_attachments ca
       JOIN attachments a ON a.id = ca.attachment_id
       LEFT JOIN complaint_responses r ON r.id = ca.response_id
       JOIN complaints c  ON c.id = coalesce(ca.complaint_id, r.complaint_id)
       JOIN orders o      ON o.id = c.order_id`;

export const findComplaintEvidence = async (client, scope, complaintId) => {
  const { rows } = await client.query(
    `SELECT a.id AS attachment_id, ca.response_id, a.mime_type, a.byte_size, a.created_at
       ${EVIDENCE_FROM}
      WHERE c.id = $1 AND ${scopeFilter(2)}
      ORDER BY ca.id`,
    [complaintId, scopeValue(scope)],
  );
  return rows;
};

export const findEvidenceFile = async (client, scope, complaintId, attachmentId) => {
  const { rows } = await client.query(
    `SELECT a.storage_key, a.mime_type
       ${EVIDENCE_FROM}
      WHERE c.id = $1 AND ${scopeFilter(2)} AND a.id = $3`,
    [complaintId, scopeValue(scope), attachmentId],
  );
  return rows[0] ?? null;
};
