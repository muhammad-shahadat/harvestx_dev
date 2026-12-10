// FR-25a to FR-25e, FR-31d, FR-36h, FR-37a, decision 14. Refunds go requested, approved, then
// processed or failed. Every function runs inside the caller's transaction; the gateway is called
// by the controller between transactions (paymentGatewayService.js).
//
// Lock order, as for payments: the order, then the payment (the cap trigger), the refund, then the
// settlement. Every refund is written under its order's lock, so two refunds of one payment are
// checked against the cap one after the other (FR-25c); the trigger in schema_extras.sql enforces
// the same rule if anything ever skips the lock.
import createHttpError from 'http-errors';
import {
  PAYOUT_STAFF_PERMISSION,
  REFUND_NOTIFICATIONS,
  REFUND_STAFF_NOTIFICATIONS,
} from '../config/refunds.js';
import { STAFF_SCOPE, addOrderRefund, lockOrderInScope } from '../models/orderModel.js';
import { insertStatusChange } from '../models/orderStatusHistoryModel.js';
import {
  findPaymentOrderId,
  findRefundablePayments,
  setLateResolution,
} from '../models/paymentModel.js';
import {
  findRefundForProcessing,
  findRefundForStaff,
  findRefundOrderId,
  insertRefund,
  isPaymentFullyRefunded,
  lockRefund,
  markRefundApproved,
  markRefundFailed,
  markRefundProcessed,
} from '../models/refundModel.js';
import {
  findOverpayment,
  insertSettlementWithRefund,
  isPickupShortageRefund,
  lockCurrentSettlement,
  syncSettlementHold,
} from '../models/settlementModel.js';
import { compareDecimal } from '../utils/decimalText.js';
import { auditChange } from './auditService.js';
import { notifyStaff, notifyUser } from './notificationService.js';

const refundNotFound = () =>
  createHttpError(404, 'Refund not found', { code: 'REFUND_NOT_FOUND' });

const paymentNotFound = () =>
  createHttpError(404, 'Payment not found', { code: 'PAYMENT_NOT_FOUND' });

const conflict = (code, message) => createHttpError(409, message, { code });

const refuse = (code, message, field) =>
  createHttpError(422, message, { code, errors: [{ field, message }] });

// FR-25d: the buyer hears of every step. The farmer reads the order history.
const notifyBuyer = (client, order, type, refund) =>
  notifyUser(client, {
    userId: order.buyer_id,
    type,
    params: {
      refund_id: refund.id,
      order_id: order.id,
      order_number: order.order_number,
      amount: refund.amount,
    },
    entityType: 'refund',
    entityId: refund.id,
  });

// The parties read the history, so the reason is a stable code, never the staff member's text.
const recordChange = (client, order, kind, { from, to, actorId, reason = null }) =>
  insertStatusChange(client, {
    orderId: order.id,
    kind,
    from,
    to,
    actorType: 'user',
    actorId,
    reason,
  });

// FR-25c: the refund must fit in what is still refundable on the payment. `field` names the input
// the amount came from.
const writeRefund = async (client, actor, order, payment, data, field) => {
  if (compareDecimal(data.amount, payment.refundable) > 0) {
    throw refuse(
      'REFUND_ABOVE_PAID',
      `At most ${payment.refundable} can still be refunded on this payment`,
      field,
    );
  }
  const { id } = await insertRefund(client, {
    paymentId: payment.id,
    orderId: order.id,
    amount: data.amount,
    reason: data.reason,
    category: data.category,
    affectsProductValue: data.affectsProductValue,
    cancellationRequestId: data.cancellationRequestId ?? null,
    complaintId: data.complaintId ?? null,
    requestedBy: actor.actorId,
  });
  if (data.affectsProductValue) {
    await syncSettlementHold(client, order.id);
  }
  await recordChange(client, order, 'refund', {
    from: null,
    to: 'requested',
    actorId: actor.actorId,
    reason: data.category,
  });
  await auditChange(client, actor, {
    action: 'refund.create',
    entityType: 'refund',
    entityId: id,
    reason: data.reason,
    newValues: {
      status: 'requested',
      payment_id: payment.id,
      order_id: order.id,
      amount: data.amount,
      category: data.category,
      affects_product_value: data.affectsProductValue,
      cancellation_request_id: data.cancellationRequestId ?? null,
      complaint_id: data.complaintId ?? null,
    },
  });
  await notifyBuyer(client, order, REFUND_NOTIFICATIONS.requested, { id, amount: data.amount });
  return id;
};

// FR-25a, FR-25b, FR-25c, FR-36h: an administrator records a refund against one payment. A
// cancellation refund comes from a cancellation request instead (cancellationRequestService.js).
export const createRefund = async (
  client,
  actor,
  { paymentId, amount, reason, category, affectsProductValue },
) => {
  const orderId = await findPaymentOrderId(client, STAFF_SCOPE, paymentId);
  if (!orderId) {
    throw paymentNotFound();
  }
  const order = await lockOrderInScope(client, STAFF_SCOPE, orderId);
  const [payment] = await findRefundablePayments(client, order.id, { paymentId, keptOnly: false });
  if (!payment) {
    throw conflict('PAYMENT_NOT_REFUNDABLE', 'Only a successful payment can be refunded');
  }
  // FR-24d: a late payment's own refund is for the money the order could not take.
  if (category === 'late_payment' && payment.late_resolution !== 'refund_required') {
    throw refuse(
      'NOT_A_LATE_PAYMENT',
      'Only a late payment waiting for its refund takes this category',
      'category',
    );
  }
  const id = await writeRefund(
    client,
    actor,
    order,
    payment,
    { amount, reason, category, affectsProductValue },
    'amount',
  );
  return findRefundForStaff(client, id);
};

// FR-22c, FR-25a, decision 14: the refund of a cancelled paid order, for the amount the
// administrator entered. It goes against the payment that still holds the most, and must fit in
// it. Call with the order locked. Returns the refund id.
export const createCancellationRefund = async (
  client,
  actor,
  order,
  { cancellationRequestId, amount, affectsProductValue, reason },
) => {
  const [payment] = await findRefundablePayments(client, order.id, { keptOnly: true });
  if (!payment) {
    throw conflict('PAYMENT_NOT_REFUNDABLE', 'This order holds no payment to refund');
  }
  return writeRefund(
    client,
    actor,
    order,
    payment,
    { amount, reason, category: 'cancellation', affectsProductValue, cancellationRequestId },
    'refund_amount',
  );
};

// FR-28f, FR-25c: the buyer gets back the value of what was not collected. It goes against the
// payment that still holds the most, and never more than that payment can still refund: an
// earlier refund may already have used part of it. Call with the order locked. Returns null when
// nothing is left to refund.
export const createShortageRefund = async (client, actor, order, { amount, reason }) => {
  const [payment] = await findRefundablePayments(client, order.id, { keptOnly: true });
  if (!payment || compareDecimal(payment.refundable, '0') <= 0) {
    return null;
  }
  const capped = compareDecimal(amount, payment.refundable) > 0 ? payment.refundable : amount;
  const id = await writeRefund(
    client,
    actor,
    order,
    payment,
    { amount: capped, reason, category: 'shortage', affectsProductValue: true },
    'actual_quantity',
  );
  return { id, amount: capped };
};

// FR-30f, FR-25c: one refund decided by a complaint resolution. Call with the order locked and a
// payment from findRefundablePayments. Returns the refund id.
export const createComplaintRefund = (
  client,
  actor,
  order,
  payment,
  { complaintId, amount, affectsProductValue, reason },
) =>
  writeRefund(
    client,
    actor,
    order,
    payment,
    { amount, reason, category: 'complaint', affectsProductValue, complaintId },
    'amount',
  );

const lockStaffRefund = async (client, refundId) => {
  const orderId = await findRefundOrderId(client, refundId);
  if (!orderId) {
    throw refundNotFound();
  }
  const order = await lockOrderInScope(client, STAFF_SCOPE, orderId);
  const refund = order && (await lockRefund(client, order.id, refundId));
  if (!refund) {
    throw refundNotFound();
  }
  return { order, refund };
};

const wrongStatus = (refund, expected) =>
  conflict(
    `REFUND_NOT_${expected.toUpperCase()}`,
    `This refund is ${refund.status}; only a ${expected} refund can be changed this way`,
  );

// FR-25a, FR-25d, FR-36h.
export const approveRefund = async (client, actor, refundId, { reason }) => {
  const { order, refund } = await lockStaffRefund(client, refundId);
  if (refund.status !== 'requested') {
    throw wrongStatus(refund, 'requested');
  }
  await markRefundApproved(client, refund.id, actor.actorId);
  await recordChange(client, order, 'refund', {
    from: 'requested',
    to: 'approved',
    actorId: actor.actorId,
    reason: refund.category,
  });
  await auditChange(client, actor, {
    action: 'refund.approve',
    entityType: 'refund',
    entityId: refund.id,
    reason,
    oldValues: { status: 'requested' },
    newValues: { status: 'approved' },
  });
  await notifyBuyer(client, order, REFUND_NOTIFICATIONS.approved, refund);
  return findRefundForStaff(client, refund.id);
};

// What the controller hands the gateway. Read without a lock: recording the answer locks and
// checks again, and the gateway refunds once per refund id however often it is asked.
export const prepareRefundProcessing = async (client, refundId, gatewayName) => {
  const refund = await findRefundForProcessing(client, refundId);
  if (!refund) {
    throw refundNotFound();
  }
  if (refund.status !== 'approved') {
    throw wrongStatus(refund, 'approved');
  }
  if (refund.gateway !== gatewayName) {
    throw conflict('PAYMENT_GATEWAY_CHANGED', 'This payment was made through another gateway');
  }
  return refund;
};

// FR-25e, FR-31d, decision 14: a refund of product value lowers what the farmer is owed. Only a
// settlement that already exists gets a new version (a first version written later counts the
// refund itself); if the farmer was paid more than the new net payable, payout staff recover it.
const deductFromSettlement = async (client, order, refund) => {
  const current = await lockCurrentSettlement(client, order.id);
  if (!current) {
    return null;
  }
  // An actual-quantity statement already leaves the missing goods out of the product value.
  if (current.quantity_basis === 'actual' && (await isPickupShortageRefund(client, refund.id))) {
    return null;
  }
  const next = await insertSettlementWithRefund(client, current.id, refund.amount);
  const { paid_out: paidOut, is_overpaid: isOverpaid } = await findOverpayment(
    client,
    order.id,
    next.net_payable,
  );
  if (isOverpaid) {
    await notifyStaff(client, PAYOUT_STAFF_PERMISSION, {
      type: REFUND_STAFF_NOTIFICATIONS.recoveryNeeded,
      params: {
        order_id: order.id,
        order_number: order.order_number,
        settlement_id: next.id,
        net_payable: next.net_payable,
        paid_out: paidOut,
        refund_id: refund.id,
      },
      entityType: 'settlement',
      entityId: next.id,
    });
  }
  return { version: next.version, net_payable: next.net_payable };
};

const applyProcessed = async (client, actor, order, refund, answer) => {
  await markRefundProcessed(client, refund.id, answer.providerRefundRef);
  const money = await addOrderRefund(client, order.id, refund.amount);
  await recordChange(client, order, 'refund', {
    from: 'approved',
    to: 'processed',
    actorId: actor.actorId,
    reason: refund.category,
  });
  if (money.payment_status !== order.payment_status) {
    await recordChange(client, order, 'payment', {
      from: order.payment_status,
      to: money.payment_status,
      actorId: actor.actorId,
      reason: 'refund_processed',
    });
  }
  // FR-24d: a late payment given back in full is settled.
  if (await isPaymentFullyRefunded(client, refund.payment_id)) {
    await setLateResolution(client, order.id, refund.payment_id, {
      from: 'refund_required',
      to: 'refunded',
    });
  }
  const settlement = refund.affects_product_value
    ? await deductFromSettlement(client, order, refund)
    : null;
  await auditChange(client, actor, {
    action: 'refund.process',
    entityType: 'refund',
    entityId: refund.id,
    oldValues: { status: 'approved', payment_status: order.payment_status },
    newValues: {
      status: 'processed',
      provider_refund_ref: answer.providerRefundRef,
      payment_status: money.payment_status,
      refund_total: money.refund_total,
      settlement,
    },
  });
  await notifyBuyer(client, order, REFUND_NOTIFICATIONS.processed, refund);
};

const applyFailed = async (client, actor, order, refund, answer) => {
  await markRefundFailed(client, refund.id, answer.failureReason);
  await recordChange(client, order, 'refund', {
    from: 'approved',
    to: 'failed',
    actorId: actor.actorId,
    reason: answer.failureReason,
  });
  await auditChange(client, actor, {
    action: 'refund.process',
    entityType: 'refund',
    entityId: refund.id,
    oldValues: { status: 'approved' },
    newValues: { status: 'failed', failure_reason: answer.failureReason },
  });
  await notifyBuyer(client, order, REFUND_NOTIFICATIONS.failed, refund);
};

// FR-25b, FR-25d, FR-25e, FR-36h. `answer` comes from refundGatewayPayment, asked outside any
// transaction. Two requests that both asked the gateway meet on the order lock here: the first
// records the outcome, the second finds the refund no longer approved. A `pending` answer changes
// nothing; processing again asks again.
export const recordRefundOutcome = async (client, actor, refundId, answer) => {
  const { order, refund } = await lockStaffRefund(client, refundId);
  if (refund.status !== 'approved') {
    throw wrongStatus(refund, 'approved');
  }
  if (answer.status === 'processed') {
    await applyProcessed(client, actor, order, refund, answer);
  } else if (answer.status === 'failed') {
    await applyFailed(client, actor, order, refund, answer);
  }
  // A paid or refused refund no longer holds the farmer's statement.
  await syncSettlementHold(client, order.id);
  return { outcome: answer.status, refund: await findRefundForStaff(client, refund.id) };
};
