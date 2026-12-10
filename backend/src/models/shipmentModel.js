// FR-22d, FR-22e, FR-29. A shipment belongs to its order: party queries join the order and filter
// there. Everything else here is staff only (the routes require `logistics`).
//
// Every change first locks the order row (orderModel.js) and then, in a later statement, the
// shipment, so what is read here is current.

import { scopeFilter, scopeValue } from './orderModel.js';

const LOCK_COLUMNS = `sh.id, sh.order_id, sh.run_id, sh.status, sh.failed_attempts,
         (SELECT r.status FROM delivery_runs r WHERE r.id = sh.run_id) AS run_status`;

// A shipment never moves to another order, so this may be read before the order is locked.
export const findShipmentOrderId = async (client, shipmentId) => {
  const { rows } = await client.query('SELECT order_id FROM shipments WHERE id = $1', [
    shipmentId,
  ]);
  return rows[0]?.order_id ?? null;
};

// The order and run of a shipment, read before anything is locked, so the run can be locked first
// (lock order: run, then order). Only a `scheduled` shipment ever changes run, and the callers act
// on shipments past that, which they check again under the locks.
export const findShipmentRef = async (client, shipmentId) => {
  const { rows } = await client.query('SELECT order_id, run_id FROM shipments WHERE id = $1', [
    shipmentId,
  ]);
  return rows[0] ?? null;
};

export const lockOrderShipment = async (client, scope, orderId) => {
  const { rows } = await client.query(
    `SELECT ${LOCK_COLUMNS}
       FROM shipments sh
       JOIN orders o ON o.id = sh.order_id
      WHERE o.id = $1 AND ${scopeFilter(2)}
        FOR UPDATE OF sh`,
    [orderId, scopeValue(scope)],
  );
  return rows[0] ?? null;
};

// order_id is unique: a second shipment for an order is refused by the database (23505).
export const insertShipment = async (client, { orderId, runId, partnerId }) => {
  const { rows } = await client.query(
    `INSERT INTO shipments (order_id, run_id, partner_id)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [orderId, runId, partnerId],
  );
  return rows[0].id;
};

// A shipment released by a cancelled run goes onto another one.
export const reassignShipment = async (client, shipmentId, { runId, partnerId }) => {
  const { rowCount } = await client.query(
    `UPDATE shipments
        SET run_id = $2, partner_id = $3, scheduled_at = now()
      WHERE id = $1 AND run_id IS NULL AND status = 'scheduled'`,
    [shipmentId, runId, partnerId],
  );
  return rowCount > 0;
};

export const releaseShipment = async (client, shipmentId, runId) => {
  await client.query(
    `UPDATE shipments SET run_id = NULL, partner_id = NULL
      WHERE id = $1 AND run_id = $2 AND status = 'scheduled'`,
    [shipmentId, runId],
  );
};

// The database refuses `delivered` without a receipt proof (shipments_require_receipt_proof).
export const setShipmentStatus = async (client, shipmentId, { from, to }) => {
  const { rowCount } = await client.query(
    `UPDATE shipments
        SET status = $3::shipment_status,
            delivered_at = CASE WHEN $3::shipment_status = 'delivered' THEN now()
                                ELSE delivered_at END
      WHERE id = $1 AND status = $2::shipment_status`,
    [shipmentId, from, to],
  );
  return rowCount > 0;
};

// FR-29b. Append-only.
export const insertShipmentEvent = async (
  client,
  { shipmentId, status, reason = null, notes = null, recordedBy },
) => {
  await client.query(
    `INSERT INTO shipment_events (shipment_id, status, reason, notes, recorded_by)
     VALUES ($1, $2, $3, $4, $5)`,
    [shipmentId, status, reason, notes, recordedBy],
  );
};

// FR-22e. The maximum is the order's own copy of the setting (FR-38b).
export const countFailedDelivery = async (client, shipmentId) => {
  const { rows } = await client.query(
    `UPDATE shipments sh
        SET failed_attempts = sh.failed_attempts + 1
       FROM orders o
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
      WHERE sh.id = $1 AND o.id = sh.order_id
     RETURNING sh.failed_attempts,
               sh.failed_attempts >= (s.settings_used #>> '{max_failed_delivery_attempts,value}')::int
                 AS limit_reached`,
    [shipmentId],
  );
  return rows[0];
};

// FR-22e: an administrator rescheduled a shipment in exception, so it gets a fresh set of attempts.
// The attempts already made stay in delivery_attempts. Staff only; call with the shipment locked.
export const resetFailedAttempts = async (client, shipmentId) => {
  await client.query('UPDATE shipments SET failed_attempts = 0 WHERE id = $1', [shipmentId]);
};

const ATTEMPT_COLUMNS = `id, shipment_id, kind, attempted_at, reason, parties_notified,
         rescheduled_to, recorded_by`;

export const insertDeliveryAttempt = async (client, attempt) => {
  const { rows } = await client.query(
    `INSERT INTO delivery_attempts (shipment_id, kind, reason, parties_notified,
                                    evidence_attachment_id, rescheduled_to, recorded_by)
     VALUES ($1, $2, $3, true, $4, $5::timestamptz, $6)
     RETURNING ${ATTEMPT_COLUMNS}, evidence_attachment_id IS NOT NULL AS has_evidence`,
    [
      attempt.shipmentId,
      attempt.kind,
      attempt.reason,
      attempt.evidenceAttachmentId,
      attempt.rescheduledTo,
      attempt.recordedBy,
    ],
  );
  return rows[0];
};

// Only the hash of the buyer's code is stored (FR-29d). The buyer only.
export const setConfirmationCodeHash = async (client, buyerId, shipmentId, hash) => {
  await client.query(
    `UPDATE shipments sh SET confirmation_code_hash = $3
       FROM orders o
      WHERE sh.id = $2 AND o.id = sh.order_id AND o.buyer_id = $1`,
    [buyerId, shipmentId, hash],
  );
};

export const matchesConfirmationCode = async (client, shipmentId, hash) => {
  const { rows } = await client.query(
    'SELECT confirmation_code_hash = $2 AS matches FROM shipments WHERE id = $1',
    [shipmentId, hash],
  );
  return rows[0]?.matches === true;
};

export const insertReceiptProof = async (client, proof) => {
  const { shipmentId, method, attachmentId, recordedBy } = proof;
  const { rows } = await client.query(
    `INSERT INTO receipt_proofs (shipment_id, method, attachment_id, recorded_by)
     VALUES ($1, $2, $3, $4)
     RETURNING id, shipment_id, method, attachment_id IS NOT NULL AS has_attachment, recorded_by,
               recorded_at`,
    [shipmentId, method, attachmentId, recordedBy],
  );
  return rows[0];
};

export const hasReceiptProof = async (client, shipmentId) => {
  const { rows } = await client.query(
    'SELECT EXISTS (SELECT 1 FROM receipt_proofs WHERE shipment_id = $1) AS found',
    [shipmentId],
  );
  return rows[0].found;
};

// --- Staff reads (FR-29a, FR-35d) ---------------------------------------------------------------

const SELECT_SHIPMENT = `SELECT sh.id, sh.order_id, o.order_number, sh.status, sh.failed_attempts,
            sh.scheduled_at, sh.delivered_at, sh.updated_at, sh.run_id, r.status AS run_status,
            r.run_date, sh.partner_id, p.name AS partner_name, o.order_status, o.payment_status,
            o.delivery_status, o.acceptance_status, o.inspection_ends_at,
            s.crop_name_bn, s.crop_name_en, s.unit_code, s.quantity,
            s.delivery_address AS destination`;

const SHIPMENT_JOINS = `FROM shipments sh
       JOIN orders o          ON o.id = sh.order_id
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
       LEFT JOIN delivery_runs r     ON r.id = sh.run_id
       LEFT JOIN delivery_partners p ON p.id = sh.partner_id`;

const FILTER = `($1::shipment_status IS NULL OR sh.status = $1)
        AND ($2::uuid IS NULL OR sh.run_id = $2)
        AND ($3::order_status IS NULL OR o.order_status = $3)`;

const filterValues = ({ status, runId, orderStatus }) => [status, runId, orderStatus];

export const countShipments = async (client, filter) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total
       FROM shipments sh
       JOIN orders o ON o.id = sh.order_id
      WHERE ${FILTER}`,
    filterValues(filter),
  );
  return rows[0].total;
};

export const findShipments = async (client, filter, { limit, offset }) => {
  const { rows } = await client.query(
    `${SELECT_SHIPMENT}
       ${SHIPMENT_JOINS}
      WHERE ${FILTER}
      ORDER BY sh.updated_at DESC, sh.id
      LIMIT $4 OFFSET $5`,
    [...filterValues(filter), limit, offset],
  );
  return rows;
};

export const findShipmentById = async (client, shipmentId) => {
  const { rows } = await client.query(
    `${SELECT_SHIPMENT},
            sh.confirmation_code_hash IS NOT NULL AS has_confirmation_code
       ${SHIPMENT_JOINS}
      WHERE sh.id = $1`,
    [shipmentId],
  );
  return rows[0] ?? null;
};

export const findShipmentEvents = async (client, shipmentId) => {
  const { rows } = await client.query(
    `SELECT id, status, reason, notes, recorded_by, occurred_at
       FROM shipment_events
      WHERE shipment_id = $1
      ORDER BY id`,
    [shipmentId],
  );
  return rows;
};

export const findDeliveryAttempts = async (client, shipmentId) => {
  const { rows } = await client.query(
    `SELECT d.id, d.shipment_id, d.kind, d.attempted_at, d.reason, d.parties_notified,
            d.rescheduled_to, d.recorded_by, a.storage_key, a.mime_type
       FROM delivery_attempts d
       LEFT JOIN attachments a ON a.id = d.evidence_attachment_id
      WHERE d.shipment_id = $1
      ORDER BY d.attempted_at, d.id`,
    [shipmentId],
  );
  return rows;
};

export const findReceiptProofs = async (client, shipmentId) => {
  const { rows } = await client.query(
    `SELECT rp.id, rp.shipment_id, rp.method, rp.recorded_by, rp.recorded_at, a.storage_key,
            a.mime_type
       FROM receipt_proofs rp
       LEFT JOIN attachments a ON a.id = rp.attachment_id
      WHERE rp.shipment_id = $1
      ORDER BY rp.recorded_at, rp.id`,
    [shipmentId],
  );
  return rows;
};

export const findShipmentPickupRecord = async (client, shipmentId) => {
  const { rows } = await client.query(
    `SELECT id, shipment_id, picked_up_at, package_count, actual_quantity, actual_kg,
            operator_grade, farmer_acknowledged, recorded_by, created_at
       FROM pickup_records
      WHERE shipment_id = $1`,
    [shipmentId],
  );
  return rows[0] ?? null;
};

// --- Party reads (FR-26d, FR-29c) ---------------------------------------------------------------
//
// Neither the partner nor anything about the other party is selected: only the order's own
// progress and the caller's side of the schedule.

export const findPartyShipment = async (client, userId, orderId) => {
  const { rows } = await client.query(
    `SELECT o.id AS order_id, o.order_number,
            CASE WHEN o.buyer_id = $1 THEN 'buyer' ELSE 'farmer' END AS my_role,
            o.order_status, o.delivery_status, o.acceptance_status, o.inspection_ends_at,
            dp.order_id IS NOT NULL AS has_delivery_plan, dp.pickup_window_start,
            dp.pickup_window_end, dp.delivery_window_start, dp.delivery_window_end,
            sh.id AS shipment_id, sh.status AS shipment_status, sh.failed_attempts,
            sh.scheduled_at, sh.delivered_at
       FROM orders o
       LEFT JOIN order_delivery_plans dp ON dp.order_id = o.id
       LEFT JOIN shipments sh            ON sh.order_id = o.id
      WHERE o.id = $2 AND (o.buyer_id = $1 OR o.farmer_id = $1)`,
    [userId, orderId],
  );
  return rows[0] ?? null;
};

// `notes` are for staff and the recording operator is not named.
export const findPartyShipmentEvents = async (client, userId, orderId) => {
  const { rows } = await client.query(
    `SELECT e.id, e.status, e.reason, e.occurred_at
       FROM shipment_events e
       JOIN shipments sh ON sh.id = e.shipment_id
       JOIN orders o     ON o.id = sh.order_id
      WHERE o.id = $2 AND (o.buyer_id = $1 OR o.farmer_id = $1)
      ORDER BY e.id`,
    [userId, orderId],
  );
  return rows;
};
