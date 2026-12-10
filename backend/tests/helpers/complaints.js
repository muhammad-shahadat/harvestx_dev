import assert from 'node:assert/strict';
import { query } from './auth.js';
import { as } from './data.js';
import {
  collectedOrder,
  dispatchedOrder,
  pickedUp,
  receiptProof,
  updateStatus,
} from './shipments.js';

// Step 19: acceptance and complaints. Delivered orders, complaints, settlements and the rows they
// reference stay on the database.

const markDelivered = async (operator, shipmentId) => {
  const proof = await receiptProof(operator, shipmentId, { method: 'recipient_confirmation' });
  assert.equal(proof.status, 201, JSON.stringify(proof.body));
  const res = await updateStatus(operator, shipmentId, { status: 'delivered' });
  assert.equal(res.status, 201, JSON.stringify(res.body));
};

// A paid order that has been delivered, so its inspection period is running. With
// `actualQuantity` the goods are collected through a pickup record holding that quantity.
export const deliveredOrder = async (world, listing, operator, partner, { actualQuantity } = {}) => {
  let made;
  if (actualQuantity) {
    made = await dispatchedOrder(world, listing, operator, partner);
    await pickedUp(operator, made.shipmentId, { actual_quantity: actualQuantity });
  } else {
    made = await collectedOrder(world, listing, operator, partner);
  }
  await markDelivered(operator, made.shipmentId);
  return made.order;
};

export const endInspection = (orderId) =>
  query(`UPDATE orders SET inspection_ends_at = now() - interval '1 second' WHERE id = $1`, [
    orderId,
  ]);

export const acceptDelivery = (user, orderId) =>
  as(user, 'post', `/orders/${orderId}/accept-delivery`).send({});

export const complaintBody = (overrides = {}) => ({
  type: 'damage',
  description: 'test_complaint two sacks were torn',
  affected_quantity: '2',
  ...overrides,
});

export const complain = (user, orderId, fields = complaintBody(), photo = null) => {
  const request = as(user, 'post', `/orders/${orderId}/complaints`);
  return photo ? request.field(fields).attach('evidence', photo, 'evidence.png') : request.send(fields);
};

export const raised = async (world, orderId) => {
  const res = await complain(world.buyer, orderId);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.payload;
};

export const respond = (user, complaintId, body = { body: 'test_reply packed with care' }, photo) => {
  const request = as(user, 'post', `/complaints/${complaintId}/responses`);
  return photo ? request.field(body).attach('evidence', photo, 'evidence.png') : request.send(body);
};

export const resolve = (user, complaintId, body) =>
  as(user, 'post', `/admin/complaints/${complaintId}/resolve`).send({
    reason: 'test_reason photos checked',
    ...body,
  });

export const settlementsOf = (orderId) =>
  query(
    `SELECT version, is_current, quantity_basis, quantity, product_value, commission_amount,
            refunds_deducted, adjustments_deducted, net_payable, eligibility, hold_reason
       FROM settlements WHERE order_id = $1 ORDER BY version`,
    [orderId],
  );

export const acceptanceState = async (orderId) => {
  const [row] = await query(
    `SELECT order_status, acceptance_status, delivered_at, buyer_accepted_at
       FROM orders WHERE id = $1`,
    [orderId],
  );
  return row;
};

export const complaintsOf = (orderId) =>
  query('SELECT id, status, resolution, refund_id FROM complaints WHERE order_id = $1', [orderId]);

// What the statement of an untouched order should hold, worked out from its own snapshot.
export const expectedStatement = async (orderId, quantity = null) => {
  const [row] = await query(
    `SELECT v.product_value::numeric(14,2)::text AS product_value,
            round(v.product_value * v.rate, 2)::numeric(14,2)::text AS commission_amount,
            (v.product_value - round(v.product_value * v.rate, 2))::numeric(14,2)::text AS net
       FROM (SELECT round(coalesce($2::numeric, s.quantity) * s.unit_price, 2) AS product_value,
                    s.commission_rate AS rate
               FROM orders o JOIN order_snapshots s ON s.id = o.current_snapshot_id
              WHERE o.id = $1) v`,
    [orderId, quantity],
  );
  return row;
};
