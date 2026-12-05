// FR-22b, FR-22c, FR-22f, FR-17f, FR-25a, FR-36h, decision 14, decision 19. After payment an
// order is not cancelled directly: either party asks, and an administrator holding `refunds`
// decides. Every function runs inside the caller's transaction.
//
// Lock order, as everywhere for orders: the aggregation pool, the order, the request, then the
// payment and refund (refundService.js), then listings.
import createHttpError from 'http-errors';
import { ORDER_NOTIFICATIONS, PRE_PAYMENT_STATUSES } from '../config/orders.js';
import {
  CANCELLATION_NOTIFICATIONS,
  CANCELLATION_RELEASE_REASON,
  LOGISTICS_STAFF_PERMISSION,
  PAID_PAYMENT_STATUSES,
  REFUND_STAFF_NOTIFICATIONS,
  REFUND_STAFF_PERMISSION,
  RESTOCKABLE_DELIVERY_STATUSES,
} from '../config/refunds.js';
import {
  decideCancellationRequest,
  findCancellationRequestForStaff,
  findCancellationRequestOrderId,
  findPartyCancellationRequest,
  insertCancellationRequest,
  insertDecidedCancellationRequest,
  linkCancellationRefund,
  lockCancellationRequest,
} from '../models/cancellationRequestModel.js';
import {
  STAFF_SCOPE,
  lockOrderInScope,
  lockPartyOrder,
  setOrderStatus,
} from '../models/orderModel.js';
import { insertStatusChange } from '../models/orderStatusHistoryModel.js';
import { releasePaidOrderReservation } from '../models/stockReservationModel.js';
import { compareDecimal } from '../utils/decimalText.js';
import { leavePool, lockOrderWithPool } from './aggregationService.js';
import { auditChange } from './auditService.js';
import { notifyStaff, notifyUser } from './notificationService.js';
import { maskOrderReason } from './orderNoteService.js';
import { getOrder, getOrderForStaff } from './orderService.js';
import { createCancellationRefund } from './refundService.js';

const orderNotFound = () =>
  createHttpError(404, 'Order not found', { code: 'ORDER_NOT_FOUND' });

const requestNotFound = () =>
  createHttpError(404, 'Cancellation request not found', {
    code: 'CANCELLATION_REQUEST_NOT_FOUND',
  });

const conflict = (code, message) => createHttpError(409, message, { code });

const refuse = (code, message, field) =>
  createHttpError(422, message, { code, errors: [{ field, message }] });

const notifyAboutOrder = (client, userId, type, order, params = {}) =>
  notifyUser(client, {
    userId,
    type,
    params: { order_id: order.id, order_number: order.order_number, ...params },
    entityType: 'order',
    entityId: order.id,
  });

const recordStatus = (client, order, { from, to, actorId, reason = null }) =>
  insertStatusChange(client, {
    orderId: order.id,
    kind: 'order',
    from,
    to,
    actorType: 'user',
    actorId,
    reason,
  });

// FR-22b: a paid order that is not yet delivered. Delivered goods are a complaint (FR-30).
const assertPaidAndCancellable = (order) => {
  if (order.has_open_payment) {
    throw conflict('PAYMENT_IN_PROGRESS', 'A payment for this order is in progress');
  }
  if (order.order_status === 'cancellation_requested') {
    throw conflict(
      'CANCELLATION_ALREADY_REQUESTED',
      'A cancellation of this order is already waiting for a decision',
    );
  }
  if (PRE_PAYMENT_STATUSES.includes(order.order_status) && order.payment_status === 'unpaid') {
    throw conflict('USE_CANCEL', 'This order is not paid yet; cancel it directly');
  }
  if (order.order_status !== 'confirmed' || !PAID_PAYMENT_STATUSES.includes(order.payment_status)) {
    throw conflict('ORDER_NOT_CANCELLABLE', 'This order can no longer be cancelled');
  }
  if (order.delivery_status === 'delivered') {
    throw conflict('ORDER_DELIVERED', 'This order was delivered; raise a complaint instead');
  }
};

// FR-22b, FR-14, decision 19: either party of a paid order, whatever their current role or account
// status (FR-2f). The order waits in `cancellation_requested` until an administrator decides.
export const requestCancellation = async (client, userId, orderId, { reason }) => {
  const order = await lockPartyOrder(client, userId, orderId);
  if (!order) {
    throw orderNotFound();
  }
  assertPaidAndCancellable(order);

  const masked = await maskOrderReason(client, userId, order.id, reason);
  const { id } = await insertCancellationRequest(client, {
    orderId: order.id,
    requestedBy: userId,
    reason: masked.text,
    orderStage: order.order_status,
  });
  await setOrderStatus(client, { partyId: userId }, order.id, {
    from: order.order_status,
    to: 'cancellation_requested',
  });
  await recordStatus(client, order, {
    from: order.order_status,
    to: 'cancellation_requested',
    actorId: userId,
    reason: masked.text,
  });
  const otherParty = order.my_role === 'buyer' ? order.farmer_id : order.buyer_id;
  await notifyAboutOrder(client, otherParty, CANCELLATION_NOTIFICATIONS.requested, order, {
    cancellation_request_id: id,
    requested_by: order.my_role,
  });
  await notifyStaff(client, REFUND_STAFF_PERMISSION, {
    type: REFUND_STAFF_NOTIFICATIONS.cancellationRequested,
    params: {
      cancellation_request_id: id,
      order_id: order.id,
      order_number: order.order_number,
      requested_by: order.my_role,
    },
    entityType: 'cancellation_request',
    entityId: id,
  });
  return {
    cancellationRequest: await findPartyCancellationRequest(client, userId, id),
    order: await getOrder(client, userId, order.id),
    wasMasked: masked.wasMasked,
  };
};

// FR-22c, FR-17f, FR-25a: the order ends. Before pickup its stock goes back to the listing;
// after, the goods are on the way and operations are told to stop and return them. The refund,
// when the administrator gives one, starts `requested` (decision 14). Returns the refund id.
const endPaidOrder = async (
  client,
  actor,
  order,
  { from, cancellationRequestId, refundAmount, affectsProductValue, note },
) => {
  const refundId =
    compareDecimal(refundAmount, '0') > 0
      ? await createCancellationRefund(client, actor, order, {
          cancellationRequestId,
          amount: refundAmount,
          affectsProductValue,
          reason: note,
        })
      : null;
  await setOrderStatus(client, STAFF_SCOPE, order.id, { from, to: 'cancelled' });
  await recordStatus(client, order, {
    from,
    to: 'cancelled',
    actorId: actor.actorId,
    reason: 'cancelled_after_payment',
  });
  const restocked = RESTOCKABLE_DELIVERY_STATUSES.includes(order.delivery_status)
    ? (await releasePaidOrderReservation(client, order.id, {
        reason: CANCELLATION_RELEASE_REASON,
        actorId: actor.actorId,
      })) !== null
    : false;
  await leavePool(client, STAFF_SCOPE, order);
  if (order.delivery_status !== 'not_scheduled') {
    await notifyStaff(client, LOGISTICS_STAFF_PERMISSION, {
      type: REFUND_STAFF_NOTIFICATIONS.deliveryCancelled,
      params: {
        order_id: order.id,
        order_number: order.order_number,
        delivery_status: order.delivery_status,
        restocked,
      },
      entityType: 'order',
      entityId: order.id,
    });
  }
  return { refundId, restocked };
};

const notifyParties = async (client, order, type, params) => {
  for (const userId of [order.buyer_id, order.farmer_id]) {
    await notifyAboutOrder(client, userId, type, order, params);
  }
};

const lockPendingRequest = async (client, requestId) => {
  const orderId = await findCancellationRequestOrderId(client, requestId);
  if (!orderId) {
    throw requestNotFound();
  }
  const order = await lockOrderWithPool(client, STAFF_SCOPE, orderId, () =>
    lockOrderInScope(client, STAFF_SCOPE, orderId),
  );
  const request = order && (await lockCancellationRequest(client, order.id, requestId));
  if (!request) {
    throw requestNotFound();
  }
  if (request.status !== 'pending' || order.order_status !== 'cancellation_requested') {
    throw conflict(
      'CANCELLATION_REQUEST_DECIDED',
      `This cancellation request was already ${request.status}`,
    );
  }
  return { order, request };
};

const staffView = async (client, requestId, orderId) => ({
  cancellation_request: await findCancellationRequestForStaff(client, requestId),
  order: await getOrderForStaff(client, orderId),
});

// FR-22c, FR-22f, FR-25a, FR-36h, decision 14.
export const approveCancellationRequest = async (
  client,
  actor,
  requestId,
  { refundAmount, affectsProductValue, note },
) => {
  const { order, request } = await lockPendingRequest(client, requestId);
  const { refundId, restocked } = await endPaidOrder(client, actor, order, {
    from: 'cancellation_requested',
    cancellationRequestId: request.id,
    refundAmount,
    affectsProductValue,
    note,
  });
  await decideCancellationRequest(client, request.id, {
    status: 'approved',
    decidedBy: actor.actorId,
    note,
    refundId,
  });
  await auditChange(client, actor, {
    action: 'cancellation_request.approve',
    entityType: 'cancellation_request',
    entityId: request.id,
    reason: note,
    oldValues: { status: 'pending', order_status: 'cancellation_requested' },
    newValues: {
      status: 'approved',
      order_status: 'cancelled',
      refund_id: refundId,
      refund_amount: refundAmount,
      restocked,
    },
  });
  await notifyParties(client, order, CANCELLATION_NOTIFICATIONS.approved, {
    cancellation_request_id: request.id,
    refund_amount: refundAmount,
  });
  return staffView(client, request.id, order.id);
};

// FR-22c, FR-22f, FR-36h: the order goes back to where it was.
export const rejectCancellationRequest = async (client, actor, requestId, { note }) => {
  const { order, request } = await lockPendingRequest(client, requestId);
  await decideCancellationRequest(client, request.id, {
    status: 'rejected',
    decidedBy: actor.actorId,
    note,
  });
  await setOrderStatus(client, STAFF_SCOPE, order.id, {
    from: 'cancellation_requested',
    to: request.order_stage,
  });
  await recordStatus(client, order, {
    from: 'cancellation_requested',
    to: request.order_stage,
    actorId: actor.actorId,
    reason: 'cancellation_rejected',
  });
  await auditChange(client, actor, {
    action: 'cancellation_request.reject',
    entityType: 'cancellation_request',
    entityId: request.id,
    reason: note,
    oldValues: { status: 'pending', order_status: 'cancellation_requested' },
    newValues: { status: 'rejected', order_status: request.order_stage },
  });
  await notifyParties(client, order, CANCELLATION_NOTIFICATIONS.rejected, {
    cancellation_request_id: request.id,
  });
  return staffView(client, request.id, order.id);
};

// FR-2f, FR-36e, FR-22c: staff cancel a restricted user's paid order (POST /admin/orders/:id/cancel).
// The decision is made at once, so the request is recorded as approved. `order` is locked, after
// its pool, by the caller (orderLifecycleService.js).
export const cancelPaidOrderAsStaff = async (
  client,
  actor,
  order,
  { reason, refundAmount, affectsProductValue },
) => {
  if (refundAmount === null || refundAmount === undefined) {
    throw refuse(
      'REFUND_AMOUNT_REQUIRED',
      'This order is paid; say how much to refund, 0 for nothing',
      'refund_amount',
    );
  }
  assertPaidAndCancellable(order);
  const { id } = await insertDecidedCancellationRequest(client, {
    orderId: order.id,
    staffId: actor.actorId,
    reason,
    orderStage: order.order_status,
  });
  const { refundId, restocked } = await endPaidOrder(client, actor, order, {
    from: order.order_status,
    cancellationRequestId: id,
    refundAmount,
    affectsProductValue,
    note: reason,
  });
  if (refundId) {
    await linkCancellationRefund(client, id, refundId);
  }
  await auditChange(client, actor, {
    action: 'order.cancel',
    entityType: 'order',
    entityId: order.id,
    reason,
    oldValues: { order_status: order.order_status },
    newValues: {
      order_status: 'cancelled',
      cancellation_request_id: id,
      refund_id: refundId,
      refund_amount: refundAmount,
      restocked,
    },
  });
  // As for an unpaid order cancelled by staff: the reason stays in the audit entry only.
  await notifyParties(client, order, ORDER_NOTIFICATIONS.cancelled, {
    cancelled_by: 'staff',
    refund_amount: refundAmount,
  });
};
