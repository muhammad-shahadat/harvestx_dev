// FR-30b, FR-30d, FR-30g, FR-31d, FR-31g, FR-31h: a delivery is accepted by the buyer within the
// inspection period, or automatically after it. Every function runs inside the caller's
// transaction and locks the order first, so accepting, complaining and the job give one outcome.
import { ACCEPTANCE_NOTIFICATIONS } from '../config/complaints.js';
import {
  STAFF_SCOPE,
  lockBuyerOrder,
  lockDueInspectionOrder,
  markDeliveryAccepted,
} from '../models/orderModel.js';
import { insertStatusChange } from '../models/orderStatusHistoryModel.js';
import { insertFirstSettlement, syncSettlementHold } from '../models/settlementModel.js';
import { conflict, notifyOrderParties, orderNotFound } from './deliveryRules.js';
import { notifyUser } from './notificationService.js';
import { getOrder } from './orderService.js';

// `order` is a locked order row. Both answers to a delivery need the period still running.
export const assertInspectionOpen = (order) => {
  if (['accepted', 'auto_accepted'].includes(order.acceptance_status)) {
    throw conflict('DELIVERY_ALREADY_ACCEPTED', 'This delivery was already accepted');
  }
  if (order.acceptance_status === 'complained') {
    throw conflict('COMPLAINT_ALREADY_RAISED', 'A complaint was already raised on this delivery');
  }
  if (order.acceptance_status !== 'pending' || order.order_status !== 'confirmed') {
    throw conflict('DELIVERY_NOT_AWAITING_ACCEPTANCE', 'This order has no delivery to inspect');
  }
  if (!order.within_inspection_period) {
    throw conflict('INSPECTION_PERIOD_ENDED', 'The inspection period of this delivery has ended');
  }
};

// FR-31g, FR-31h: the first statement of an order, eligible unless a refund still holds it.
export const openSettlement = async (client, orderId, { adjustment = '0' } = {}) => {
  await insertFirstSettlement(client, orderId, adjustment);
  await syncSettlementHold(client, orderId);
};

const recordAcceptance = async (client, orderId, { to, actorType, actorId = null }) => {
  await insertStatusChange(client, {
    orderId,
    kind: 'acceptance',
    from: 'pending',
    to,
    actorType,
    actorId,
  });
  await insertStatusChange(client, {
    orderId,
    kind: 'order',
    from: 'confirmed',
    to: 'completed',
    actorType,
    actorId,
  });
};

// FR-30b: the order's buyer only; anyone else gets 404.
export const acceptDelivery = async (client, buyerId, orderId) => {
  const order = await lockBuyerOrder(client, buyerId, orderId);
  if (!order) {
    throw orderNotFound();
  }
  assertInspectionOpen(order);
  await markDeliveryAccepted(client, { partyId: buyerId }, order.id, 'accepted');
  await recordAcceptance(client, order.id, { to: 'accepted', actorType: 'user', actorId: buyerId });
  await openSettlement(client, order.id);
  await notifyUser(client, {
    userId: order.farmer_id,
    type: ACCEPTANCE_NOTIFICATIONS.accepted,
    params: { order_id: order.id, order_number: order.order_number },
    entityType: 'order',
    entityId: order.id,
  });
  return getOrder(client, buyerId, order.id);
};

// FR-30d: for the job, which has no req.user; the row is chosen by the database's own deadline.
export const autoAcceptDelivery = async (client, orderId) => {
  const order = await lockDueInspectionOrder(client, orderId);
  if (!order) {
    return false;
  }
  await markDeliveryAccepted(client, STAFF_SCOPE, order.id, 'auto_accepted');
  await recordAcceptance(client, order.id, { to: 'auto_accepted', actorType: 'system' });
  await openSettlement(client, order.id);
  await notifyOrderParties(client, order, ACCEPTANCE_NOTIFICATIONS.autoAccepted);
  return true;
};
