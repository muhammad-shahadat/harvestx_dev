import { query } from './auth.js';
import { as } from './data.js';
import { finishAtGateway, readyOrder, startPaid, verify } from './payments.js';

// Step 17: refunds and cancellation requests. Money moves only through the fake gateway
// (API_PLAN decision 3); nothing here reaches a real provider.

// A paid, confirmed order: requested, accepted, planned and paid through the fake gateway.
export const paidOrder = async (world, listing, operator, overrides = {}) => {
  const order = await readyOrder(world, listing, operator, overrides);
  const payment = await startPaid(world, order.id);
  await finishAtGateway(payment, 'succeeded');
  const verified = await verify(world.buyer, payment.id);
  if (verified.status !== 200 || verified.body.payload.outcome !== 'applied') {
    throw new Error(`Payment was not applied: ${verified.status} ${JSON.stringify(verified.body)}`);
  }
  return { order, payment: verified.body.payload.payment };
};

export const requestCancellation = (user, orderId, body = { reason: 'test_reason changed plans' }) =>
  as(user, 'post', `/orders/${orderId}/cancellation-requests`).send(body);

export const decide = (user, requestId, action, body) =>
  as(user, 'post', `/admin/cancellation-requests/${requestId}/${action}`).send(body);

export const createRefund = (user, body) => as(user, 'post', '/admin/refunds').send(body);

export const refundAction = (user, refundId, action, body = {}) =>
  as(user, 'post', `/admin/refunds/${refundId}/${action}`).send(body);

export const refundBody = (paymentId, overrides = {}) => ({
  payment_id: paymentId,
  amount: '10.00',
  reason: 'test_reason goodwill',
  category: 'other',
  affects_product_value: false,
  ...overrides,
});

export const refundsOf = (orderId) =>
  query(
    `SELECT id, payment_id, amount, category, affects_product_value, cancellation_request_id,
            status, provider_refund_ref, requested_by, approved_by, processed_at, failure_reason
       FROM refunds WHERE order_id = $1 ORDER BY created_at, id`,
    [orderId],
  );

export const cancellationRequestsOf = (orderId) =>
  query(
    `SELECT id, requested_by, reason, order_stage, status, decided_by, decision_note, refund_id
       FROM cancellation_requests WHERE order_id = $1 ORDER BY created_at, id`,
    [orderId],
  );

export const moneyState = async (orderId) => {
  const [row] = await query(
    'SELECT order_status, payment_status, refund_total FROM orders WHERE id = $1',
    [orderId],
  );
  return row;
};

export const historyOfKind = (orderId, kind) =>
  query(
    `SELECT from_value, to_value, actor_type, actor_id, reason
       FROM order_status_history WHERE order_id = $1 AND status_kind = $2 ORDER BY id`,
    [orderId, kind],
  );

export const noticesFor = (userId, type, entityType, entityId) =>
  query(
    `SELECT params FROM notifications
      WHERE user_id = $1 AND type = $2 AND entity_type = $3 AND entity_id = $4`,
    [userId, type, entityType, String(entityId)],
  );

export const setDeliveryStatus = (orderId, status) =>
  query('UPDATE orders SET delivery_status = $2 WHERE id = $1', [orderId, status]);
