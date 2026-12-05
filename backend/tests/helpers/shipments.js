import assert from 'node:assert/strict';
import { testName } from './index.js';
import { query } from './auth.js';
import { as } from './data.js';
import { decide, paidOrder, requestCancellation } from './refunds.js';

// Step 18, part A. Orders, shipments, runs, partners and proofs stay on the database with the
// append-only rows that reference them; their names carry the test prefix.

export const partnerBody = (overrides = {}) => ({
  name: testName('partner'),
  contact_phone: '01712345678',
  vehicle_type: 'pickup van',
  vehicle_reg: 'test_DHA-11',
  ...overrides,
});

export const createPartner = async (operator, overrides) => {
  const res = await as(operator, 'post', '/logistics/delivery-partners').send(
    partnerBody(overrides),
  );
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.payload;
};

export const runBody = (world, partner, orderIds, overrides = {}) => ({
  partner_id: partner.id,
  run_date: '2090-01-15',
  district_id: world.origin.district_id,
  order_ids: orderIds,
  ...overrides,
});

export const createRun = (operator, body) =>
  as(operator, 'post', '/logistics/delivery-runs').send(body);

export const plannedRun = async (world, operator, partner, orderIds) => {
  const res = await createRun(operator, runBody(world, partner, orderIds));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.payload;
};

export const addToRun = (operator, runId, orderId) =>
  as(operator, 'post', `/logistics/delivery-runs/${runId}/shipments`).send({ order_id: orderId });

export const runAction = (operator, runId, action) =>
  as(operator, 'post', `/logistics/delivery-runs/${runId}/${action}`).send({});

export const shipmentOf = async (orderId) => {
  const [row] = await query(
    `SELECT id, run_id, partner_id, status, confirmation_code_hash, failed_attempts, scheduled_at,
            delivered_at, updated_at
       FROM shipments WHERE order_id = $1`,
    [orderId],
  );
  return row ?? null;
};

export const shipmentEventsOf = (shipmentId) =>
  query(
    `SELECT status, reason, notes, recorded_by FROM shipment_events
      WHERE shipment_id = $1 ORDER BY id`,
    [shipmentId],
  );

export const runStatus = async (runId) => {
  const [row] = await query('SELECT status FROM delivery_runs WHERE id = $1', [runId]);
  return row.status;
};

export const deliveryState = async (orderId) => {
  const [row] = await query(
    `SELECT o.order_status, o.delivery_status, o.acceptance_status, o.delivered_at,
            o.buyer_accepted_at,
            extract(epoch FROM o.inspection_ends_at - o.delivered_at)::int AS inspection_seconds,
            (s.settings_used #>> '{inspection_period_hours,value}')::int * 3600
              AS expected_inspection_seconds,
            (s.settings_used #>> '{max_failed_delivery_attempts,value}')::int AS max_attempts
       FROM orders o JOIN order_snapshots s ON s.id = o.current_snapshot_id
      WHERE o.id = $1`,
    [orderId],
  );
  return row;
};

// The pickup record is part B of step 18; until then a test collects the goods itself.
export const markPickedUp = async (orderId) => {
  await query(`UPDATE shipments SET status = 'picked_up' WHERE order_id = $1`, [orderId]);
  await query(`UPDATE orders SET delivery_status = 'picked_up' WHERE id = $1`, [orderId]);
};

// A paid order on a dispatched run of its own.
export const dispatchedOrder = async (world, listing, operator, partner) => {
  const { order } = await paidOrder(world, listing, operator);
  const run = await plannedRun(world, operator, partner, [order.id]);
  const res = await runAction(operator, run.id, 'dispatch');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const shipment = await shipmentOf(order.id);
  return { order, run, shipmentId: shipment.id };
};

export const collectedOrder = async (world, listing, operator, partner) => {
  const dispatched = await dispatchedOrder(world, listing, operator, partner);
  await markPickedUp(dispatched.order.id);
  return dispatched;
};

export const updateStatus = (user, shipmentId, body) =>
  as(user, 'post', `/logistics/shipments/${shipmentId}/status-updates`).send(body);

const multipart = (user, path, fields, field, file) => {
  const request = as(user, 'post', path);
  if (!file) {
    return request.send(fields);
  }
  return request.field(fields).attach(field, file, `${field}.png`);
};

export const failedAttempt = (user, shipmentId, fields, file) =>
  multipart(user, `/logistics/shipments/${shipmentId}/failed-attempts`, fields, 'evidence', file);

export const receiptProof = (user, shipmentId, fields, file) =>
  multipart(user, `/logistics/shipments/${shipmentId}/receipt-proofs`, fields, 'proof', file);

export const receiptCode = (user, orderId) => as(user, 'post', `/orders/${orderId}/receipt-code`);

export const orderShipment = (user, orderId) => as(user, 'get', `/orders/${orderId}/shipment`);

export const proofsOf = (shipmentId) =>
  query(
    `SELECT rp.method, rp.attachment_id, rp.recorded_by, a.bucket, a.storage_key
       FROM receipt_proofs rp LEFT JOIN attachments a ON a.id = rp.attachment_id
      WHERE rp.shipment_id = $1 ORDER BY rp.recorded_at`,
    [shipmentId],
  );

export const attemptsOf = (shipmentId) =>
  query(
    `SELECT d.kind, d.reason, d.parties_notified, d.rescheduled_to, d.recorded_by, a.bucket
       FROM delivery_attempts d LEFT JOIN attachments a ON a.id = d.evidence_attachment_id
      WHERE d.shipment_id = $1 ORDER BY d.attempted_at`,
    [shipmentId],
  );

export const tomorrow = () => new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

export const askToCancel = async (world, orderId) => {
  const res = await requestCancellation(world.buyer, orderId);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.payload.cancellation_request;
};

export const approveCancel = async (admin, requestId) => {
  const res = await decide(admin, requestId, 'approve', {
    refund_amount: '0',
    note: 'test_reason approved',
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
};

export const rejectCancel = async (admin, requestId) => {
  const res = await decide(admin, requestId, 'reject', { note: 'test_reason refused' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
};

export const cancelAfterPayment = async (world, admin, orderId) => {
  const request = await askToCancel(world, orderId);
  await approveCancel(admin, request.id);
};
