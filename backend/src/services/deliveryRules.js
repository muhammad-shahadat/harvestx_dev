// FR-23f, FR-27a, FR-29, FR-37a: what every delivery step checks and records. Each function runs
// inside the caller's transaction.
import createHttpError from 'http-errors';
import { PAID_PAYMENT_STATUSES } from '../config/refunds.js';
import { insertStatusChange } from '../models/orderStatusHistoryModel.js';
import { notifyUser } from './notificationService.js';

export const conflict = (code, message, errors) => createHttpError(409, message, { code, errors });

export const refuse = (code, message, field) =>
  createHttpError(422, message, { code, errors: [{ field, message }] });

export const orderNotFound = () =>
  createHttpError(404, 'Order not found', { code: 'ORDER_NOT_FOUND' });

const blockFor = (order) => {
  if (order.order_status === 'cancelled') {
    return ['ORDER_CANCELLED', 'was cancelled'];
  }
  if (order.order_status === 'cancellation_requested') {
    return ['ORDER_CANCELLATION_PENDING', 'has a cancellation waiting for a decision'];
  }
  if (!PAID_PAYMENT_STATUSES.includes(order.payment_status)) {
    return ['ORDER_NOT_PAID', 'is not paid'];
  }
  if (order.order_status !== 'confirmed') {
    return ['ORDER_NOT_DELIVERABLE', 'is not in progress'];
  }
  return null;
};

// FR-22c, FR-23f. Cancelling an order leaves its shipment row as it was, so every delivery step
// asks the order itself, with its row locked. `field` names the request field that chose it.
export const assertDeliverable = (order, field = null) => {
  const block = blockFor(order);
  if (!block) {
    return;
  }
  const [code, reason] = block;
  const message = `Order ${order.order_number} ${reason}`;
  throw conflict(code, message, field ? [{ field, message }] : undefined);
};

// `order` is a locked order row; the actor is the farmer or an operator.
export const recordDeliveryStatus = (client, orderId, { from, to, actorId, kind = 'delivery' }) =>
  insertStatusChange(client, { orderId, kind, from, to, actorType: 'user', actorId });

// Neither party is told anything about the other (FR-1f, FR-29c).
export const notifyOrderParties = async (client, order, type, params = {}) => {
  for (const userId of [order.buyer_id, order.farmer_id]) {
    await notifyUser(client, {
      userId,
      type,
      params: { order_id: order.id, order_number: order.order_number, ...params },
      entityType: 'order',
      entityId: order.id,
    });
  }
};
