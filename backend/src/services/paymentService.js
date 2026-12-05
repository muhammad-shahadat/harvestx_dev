// FR-23a, FR-23d to FR-23g, FR-24a to FR-24f, FR-17f, FR-20g, FR-36h, decision 5. Payments and
// what they do to an order. Every function runs inside the caller's transaction; the gateway is
// called by the controller between transactions (paymentGatewayService.js).
//
// Lock order, as everywhere for orders: the aggregation pool, the order, then the payment, then
// listings. A webhook locks its event row before all of these.
import createHttpError from 'http-errors';
import {
  AGGREGATION_STAFF_NOTIFICATIONS,
  AGGREGATION_STAFF_PERMISSION,
} from '../config/aggregation.js';
import { DELIVERY_STAFF_NOTIFICATIONS, LOGISTICS_PERMISSION } from '../config/delivery.js';
import {
  BUYER_POLICY_KINDS,
  DISCREPANCY_STAFF_PERMISSION,
  LATE_PAYMENT_STAFF_PERMISSION,
  MISMATCH_ERROR,
  OPEN_PAYMENT_STATUSES,
  OUTCOMES,
  PAYMENT_NOTIFICATIONS,
  PAYMENT_RELEASE_REASON,
  PAYMENT_STAFF_NOTIFICATIONS,
} from '../config/payments.js';
import { addOrderToPool, lockPoolById } from '../models/aggregationPoolModel.js';
import { insertPaymentDocuments } from '../models/invoiceModel.js';
import {
  STAFF_SCOPE,
  findBuyerCheckout,
  findBuyerOrderRef,
  lockBuyerOrder,
  lockDueUnpaidOrder,
  lockOrderInScope,
  markOrderPaid,
  setOrderPaymentStatus,
  setOrderStatus,
} from '../models/orderModel.js';
import { insertStatusChange } from '../models/orderStatusHistoryModel.js';
import {
  closePayment,
  findAmountDue,
  findBuyerPayment,
  findLatePaymentById,
  findOpenPayment,
  findPaymentByReference,
  findPaymentOrderId,
  hasLiveRefund,
  insertPayment,
  lockPayment,
  markPaymentStarted,
  markPaymentSucceeded,
  nextAttemptNo,
  setLateResolution,
} from '../models/paymentModel.js';
import {
  lockWebhookEvent,
  markWebhookEventProcessed,
  recordWebhookEvent,
} from '../models/paymentWebhookEventModel.js';
import { insertPolicyAcknowledgements } from '../models/policyAcknowledgementModel.js';
import {
  consumeOrderReservation,
  releaseOrderReservation,
  reserveOrderStockInScope,
} from '../models/stockReservationModel.js';
import { compareDecimal } from '../utils/decimalText.js';
import { leavePool, lockOrderWithPool } from './aggregationService.js';
import { auditChange } from './auditService.js';
import { findPaymentBlocks } from './checkoutService.js';
import { notifyStaff, notifyUser } from './notificationService.js';
import { getOrder } from './orderService.js';

const PAID_STATUSES = ['paid', 'partially_refunded', 'refunded'];

const orderNotFound = () =>
  createHttpError(404, 'Order not found', { code: 'ORDER_NOT_FOUND' });

const paymentNotFound = () =>
  createHttpError(404, 'Payment not found', { code: 'PAYMENT_NOT_FOUND' });

const conflict = (code, message) => createHttpError(409, message, { code });

const party = (userId) => ({ partyId: userId });

// The buyer acting on their own payment (scopes: orderModel.js).
export const asParty = party;

const isOpen = (payment) => OPEN_PAYMENT_STATUSES.includes(payment.status);

const notifyAboutOrder = (client, userId, type, order, params = {}) =>
  notifyUser(client, {
    userId,
    type,
    params: { order_id: order.id, order_number: order.order_number, ...params },
    entityType: 'order',
    entityId: order.id,
  });

const notifyParties = async (client, order, type, params) => {
  for (const userId of [order.buyer_id, order.farmer_id]) {
    await notifyAboutOrder(client, userId, type, order, params);
  }
};

const notifyPaymentStaff = (client, permission, type, order, payment, params = {}) =>
  notifyStaff(client, permission, {
    type,
    params: {
      payment_id: payment.id,
      order_id: order.id,
      order_number: order.order_number,
      amount: payment.amount,
      ...params,
    },
    entityType: 'payment',
    entityId: payment.id,
  });

// `actor` is { type: 'user' | 'system' | 'gateway', id }.
const recordChange = (client, order, kind, { from, to, actor, reason = null }) =>
  insertStatusChange(client, {
    orderId: order.id,
    kind,
    from,
    to,
    actorType: actor.type,
    actorId: actor.id ?? null,
    reason,
  });

const GATEWAY = Object.freeze({ type: 'gateway' });
const SYSTEM = Object.freeze({ type: 'system' });

// --- Starting a payment (FR-23, FR-24c) -----------------------------------------------------------

// The buyer's open attempt, if any, so the controller can ask the gateway about it first. The order
// must be the buyer's (FR-40g).
export const findOpenAttempt = async (client, buyerId, orderId) => {
  if (!(await findBuyerOrderRef(client, buyerId, orderId))) {
    throw orderNotFound();
  }
  return findOpenPayment(client, party(buyerId), orderId);
};

// FR-23d, FR-22a, FR-28g: the buyer read the versions this order is under.
const checkBuyerPolicies = (order, versions) => {
  const wrong = BUYER_POLICY_KINDS.filter((kind) => {
    const current = order[`${kind}_policy_version`];
    return current !== null && versions[kind] !== current;
  });
  if (wrong.length > 0) {
    throw createHttpError(422, 'Read the policies of this order before paying', {
      code: 'POLICY_VERSION_MISMATCH',
      errors: wrong.map((kind) => ({
        field: `policy_versions.${kind}`,
        message: `This order is under version ${order[`${kind}_policy_version`]}`,
      })),
    });
  }
};

const assertPayable = (order, checkout, due) => {
  // Decision 5: after an approved excess the order owes more, and only the difference is charged.
  if (PAID_STATUSES.includes(order.payment_status)) {
    if (order.order_status !== 'confirmed' || !due.is_due) {
      throw conflict('ALREADY_PAID', 'This order is already paid');
    }
    return { isExtra: true };
  }
  // FR-23a: the same conditions the checkout shows.
  const blocks = findPaymentBlocks(checkout);
  if (blocks.length > 0) {
    throw createHttpError(409, blocks[0].message, {
      code: blocks[0].code,
      errors: blocks.map((block) => ({ field: '', message: block.message })),
    });
  }
  if (!due.is_due) {
    throw conflict('NOTHING_TO_PAY', 'This order has nothing left to pay');
  }
  return { isExtra: false };
};

// FR-23a, FR-23d, FR-24c, decision 5. Writes the attempt; the controller then commits and calls the
// gateway. The amount is the server's: what the current terms still owe.
export const preparePayment = async (
  client,
  buyerId,
  orderId,
  { snapshotVersion, policyVersions, gateway },
) => {
  const scope = party(buyerId);
  const order = await lockBuyerOrder(client, buyerId, orderId);
  if (!order) {
    throw orderNotFound();
  }
  const checkout = await findBuyerCheckout(client, buyerId, order.id);
  const due = await findAmountDue(client, scope, order.id);
  const { isExtra } = assertPayable(order, checkout, due);
  if (order.has_open_payment) {
    throw conflict('PAYMENT_IN_PROGRESS', 'A payment for this order is in progress');
  }
  // The buyer pays exactly the terms they were shown.
  if (snapshotVersion !== order.snapshot_version) {
    throw conflict('ORDER_TERMS_CHANGED', 'The terms of this order changed; reload the checkout');
  }
  checkBuyerPolicies(order, policyVersions);

  const attemptNo = await nextAttemptNo(client, scope, order.id);
  const payment = await insertPayment(client, {
    orderId: order.id,
    attemptNo,
    gateway,
    merchantRef: `${order.order_number}-${attemptNo}`,
    amount: due.due,
  });
  await insertPolicyAcknowledgements(
    client,
    buyerId,
    order.id,
    Object.fromEntries(
      BUYER_POLICY_KINDS.filter((kind) => order[`${kind}_policy_version`] !== null).map((kind) => [
        kind,
        order[`${kind}_policy_version`],
      ]),
    ),
  );
  // FR-21b. An extra charge leaves the order paid (decision 5).
  if (!isExtra && order.payment_status !== 'pending') {
    await setOrderPaymentStatus(client, scope, order.id, {
      from: order.payment_status,
      to: 'pending',
    });
    await recordChange(client, order, 'payment', {
      from: order.payment_status,
      to: 'pending',
      actor: { type: 'user', id: buyerId },
    });
  }
  return { payment, customerRef: buyerId };
};

// FR-24f: an attempt that ends without money leaves the order awaiting payment.
const closeAttempt = async (client, scope, order, paymentId, { status, raw, actor }) => {
  if (!(await closePayment(client, order.id, paymentId, { status, raw }))) {
    return false;
  }
  if (order.payment_status === 'pending') {
    await setOrderPaymentStatus(client, scope, order.id, { from: 'pending', to: 'unpaid' });
    await recordChange(client, order, 'payment', {
      from: 'pending',
      to: 'unpaid',
      actor,
      reason: `payment_${status}`,
    });
  }
  return true;
};

export const recordPaymentStarted = async (client, buyerId, payment) => {
  const order = await lockBuyerOrder(client, buyerId, payment.order_id);
  if (!order) {
    throw orderNotFound();
  }
  const started = await markPaymentStarted(client, order.id, payment.id);
  if (!started) {
    throw conflict('PAYMENT_ATTEMPT_CLOSED', 'This payment attempt was closed; start a new one');
  }
  return started;
};

// The gateway could not be reached, so it never took this attempt.
export const recordPaymentStartFailed = async (client, buyerId, payment) => {
  const order = await lockBuyerOrder(client, buyerId, payment.order_id);
  if (order) {
    await closeAttempt(client, party(buyerId), order, payment.id, {
      status: 'failed',
      raw: { start_error: 'gateway_unreachable' },
      actor: SYSTEM,
    });
  }
};

// --- Applying a gateway answer (FR-24a, FR-24b, FR-24d, FR-24f) ----------------------------------

// FR-24a: what the provider says must match the attempt exactly.
const mismatchedFields = (payment, answer) =>
  [
    answer.merchantRef !== payment.merchant_ref && 'merchant_ref',
    (answer.amount === null || compareDecimal(answer.amount, payment.amount) !== 0) && 'amount',
    answer.currency !== payment.currency && 'currency',
    !answer.providerTxnId && 'provider_txn_id',
  ].filter(Boolean);

const verification = (answer, extra = {}) => ({ provider: answer.raw, ...extra });

// FR-24d: a reinstated order counts in its district total again, if its pool is still open.
const rejoinPool = async (client, scope, order) => {
  if (!order.aggregation_pool_id) {
    return;
  }
  const pool = await lockPoolById(client, order.aggregation_pool_id);
  if (pool?.status === 'closed') {
    return;
  }
  const updated = await addOrderToPool(client, scope, pool.id, order.id);
  await notifyStaff(client, AGGREGATION_STAFF_PERMISSION, {
    type: AGGREGATION_STAFF_NOTIFICATIONS.restored,
    params: {
      pool_id: pool.id,
      district_id: pool.district_id,
      crop_id: pool.crop_id,
      total_kg: updated?.total_kg ?? pool.total_kg,
      order_id: order.id,
      order_number: order.order_number,
    },
    entityType: 'aggregation_pool',
    entityId: pool.id,
  });
};

// The order is paid and confirmed: the held stock is the buyer's, and the documents exist.
const confirmPaidOrder = async (client, scope, order, payment, { from, actor, reason = null }) => {
  await markOrderPaid(client, scope, order.id, { from, to: 'confirmed' });
  await consumeOrderReservation(client, scope, order.id);
  await recordChange(client, order, 'order', { from, to: 'confirmed', actor, reason });
  if (order.payment_status !== 'paid') {
    await recordChange(client, order, 'payment', {
      from: order.payment_status,
      to: 'paid',
      actor,
      reason,
    });
  }
  await insertPaymentDocuments(client, payment.id);
  await notifyParties(client, order, PAYMENT_NOTIFICATIONS.paid, {
    payment_id: payment.id,
    amount: payment.amount,
    late: reason !== null,
  });
};

// FR-24d: the money arrived but the order cannot take it. It is kept as paid, so the buyer's money
// is visible everywhere, and administrators with `refunds` decide (refund or reinstate).
const holdForRefund = async (client, scope, order, payment) => {
  if (!PAID_STATUSES.includes(order.payment_status)) {
    await setOrderPaymentStatus(client, scope, order.id, {
      from: order.payment_status,
      to: 'paid',
    });
    await recordChange(client, order, 'payment', {
      from: order.payment_status,
      to: 'paid',
      actor: GATEWAY,
      reason: 'late_payment',
    });
  }
  await notifyAboutOrder(client, order.buyer_id, PAYMENT_NOTIFICATIONS.lateRefundRequired, order, {
    payment_id: payment.id,
    amount: payment.amount,
  });
  await notifyPaymentStaff(
    client,
    LATE_PAYMENT_STAFF_PERMISSION,
    PAYMENT_STAFF_NOTIFICATIONS.lateReceived,
    order,
    payment,
    { order_status: order.order_status },
  );
};

const applySuccess = async (client, scope, order, payment, answer) => {
  const succeed = (isLate, lateResolution) =>
    markPaymentSucceeded(client, order.id, payment.id, {
      providerTxnId: answer.providerTxnId,
      raw: verification(answer),
      isLate,
      lateResolution,
    });
  const due = await findAmountDue(client, scope, order.id);
  const needed = due.is_due && compareDecimal(due.due, payment.amount) >= 0;

  // FR-24a: paid within the payment period.
  if (order.order_status === 'awaiting_payment' && needed) {
    await succeed(false, null);
    await confirmPaidOrder(client, scope, order, payment, { from: 'awaiting_payment', actor: GATEWAY });
    return OUTCOMES.applied;
  }

  // Decision 5: the difference after an approved excess. The order stays paid.
  if (order.order_status === 'confirmed' && PAID_STATUSES.includes(order.payment_status) && needed) {
    await succeed(false, null);
    await recordChange(client, order, 'payment', {
      from: order.payment_status,
      to: order.payment_status,
      actor: GATEWAY,
      reason: 'extra_charge_paid',
    });
    await insertPaymentDocuments(client, payment.id);
    await notifyParties(client, order, PAYMENT_NOTIFICATIONS.paid, {
      payment_id: payment.id,
      amount: payment.amount,
      extra: true,
    });
    // FR-28e: the shipment waiting at pickup may now leave with the extra quantity.
    await notifyPaymentStaff(
      client,
      LOGISTICS_PERMISSION,
      DELIVERY_STAFF_NOTIFICATIONS.excessPaid,
      order,
      payment,
    );
    return OUTCOMES.applied;
  }

  // FR-24d: the order expired unpaid before the money arrived. It comes back if the stock is still
  // there; the hold is taken and consumed at once.
  if (order.order_status === 'expired' && !PAID_STATUSES.includes(order.payment_status)) {
    if (await reserveOrderStockInScope(client, scope, order.id, { actorId: null })) {
      await succeed(true, 'reinstated');
      await confirmPaidOrder(client, scope, order, payment, {
        from: 'expired',
        actor: GATEWAY,
        reason: 'late_payment_reinstated',
      });
      await rejoinPool(client, scope, order);
      return OUTCOMES.applied;
    }
    await succeed(true, 'refund_required');
    await holdForRefund(client, scope, order, payment);
    return OUTCOMES.late;
  }

  // Cancelled or rejected meanwhile, or already paid by another attempt: the money goes back. It
  // is flagged with the late payments, the queue administrators work from (FR-24d, FR-35c).
  await succeed(true, 'refund_required');
  await holdForRefund(client, scope, order, payment);
  return OUTCOMES.late;
};

// FR-24a: the attempt is closed and reconciliation staff look at what the provider did.
const refuse = async (client, scope, order, payment, answer, fields) => {
  if (!isOpen(payment)) {
    return;
  }
  await closeAttempt(client, scope, order, payment.id, {
    status: 'failed',
    raw: verification(answer, { refused: fields }),
    actor: GATEWAY,
  });
  await notifyPaymentStaff(
    client,
    DISCREPANCY_STAFF_PERMISSION,
    PAYMENT_STAFF_NOTIFICATIONS.discrepancy,
    order,
    payment,
    { fields, provider_amount: answer.amount, provider_currency: answer.currency },
  );
};

const decide = async (client, scope, order, payment, answer) => {
  switch (answer.status) {
    case 'pending':
      return isOpen(payment) ? OUTCOMES.pending : OUTCOMES.ignored;
    case 'not_found':
      // The provider has no such payment, so nothing can be charged on it. An attempt being
      // started right now is left alone.
      if (!isOpen(payment)) {
        return OUTCOMES.ignored;
      }
      if (payment.status === 'initiated' && !payment.start_stale) {
        return OUTCOMES.pending;
      }
      await closeAttempt(client, scope, order, payment.id, {
        status: 'cancelled',
        raw: verification(answer),
        actor: GATEWAY,
      });
      return OUTCOMES.closed;
    case 'failed':
    case 'cancelled':
      if (!isOpen(payment)) {
        return OUTCOMES.duplicate;
      }
      await closeAttempt(client, scope, order, payment.id, {
        status: answer.status,
        raw: verification(answer),
        actor: GATEWAY,
      });
      await notifyAboutOrder(client, order.buyer_id, PAYMENT_NOTIFICATIONS.failed, order, {
        payment_id: payment.id,
        status: answer.status,
      });
      return OUTCOMES.closed;
    default: {
      // succeeded. FR-24b: a payment already applied stays as it is.
      if (payment.status === 'succeeded') {
        return OUTCOMES.duplicate;
      }
      const fields = mismatchedFields(payment, answer);
      if (fields.length > 0) {
        await refuse(client, scope, order, payment, answer, fields);
        return OUTCOMES.refused;
      }
      return applySuccess(client, scope, order, payment, answer);
    }
  }
};

// `scope` is the buyer for verify and the retry check, STAFF_SCOPE for a webhook (selected by the
// verified reference). `answer` comes from lookupGatewayPayment, read outside any transaction.
export const applyGatewayAnswer = async (client, scope, paymentId, answer) => {
  const orderId = await findPaymentOrderId(client, scope, paymentId);
  if (!orderId) {
    throw paymentNotFound();
  }
  const order = await lockOrderWithPool(client, scope, orderId, () =>
    lockOrderInScope(client, scope, orderId),
  );
  const payment = order && (await lockPayment(client, order.id, paymentId));
  if (!payment) {
    throw paymentNotFound();
  }
  const outcome = await decide(client, scope, order, payment, answer);
  return { outcome, paymentId: payment.id, orderId: order.id };
};

// --- Webhooks (FR-24b) ----------------------------------------------------------------------------

// Stores the callback once. Callbacks about payments this server never started are not stored,
// so nobody can fill the table with made-up references. Returns null when there is nothing to do.
export const recordWebhook = async (client, gateway, event) => {
  const payment = await findPaymentByReference(client, gateway, event.merchantRef);
  if (!payment) {
    return null;
  }
  const stored = await recordWebhookEvent(client, {
    provider: gateway,
    eventId: event.eventId,
    paymentId: payment.id,
    payload: event.payload,
  });
  // The same event id resent about another payment is the provider's mistake, not a new event.
  if (!stored || stored.payment_id !== payment.id) {
    return null;
  }
  return stored;
};

export const processWebhook = async (client, eventRowId, answer) => {
  const event = await lockWebhookEvent(client, eventRowId);
  if (!event || event.processed_at) {
    return { outcome: OUTCOMES.duplicate };
  }
  const result = await applyGatewayAnswer(client, STAFF_SCOPE, event.payment_id, answer);
  await markWebhookEventProcessed(
    client,
    event.id,
    result.outcome === OUTCOMES.refused ? MISMATCH_ERROR : null,
  );
  return result;
};

// --- Expiry (FR-23g, FR-20g, FR-17f) --------------------------------------------------------------

// One due order, locked after its pool. False when it is no longer due or another transaction
// holds it. An attempt still open stays open: if its money arrives, it is a late payment (FR-24d).
export const expireUnpaidOrder = async (client, orderId) => {
  const order = await lockOrderWithPool(client, STAFF_SCOPE, orderId, () =>
    lockDueUnpaidOrder(client, orderId),
  );
  if (!order) {
    return false;
  }
  await setOrderStatus(client, STAFF_SCOPE, order.id, { from: 'awaiting_payment', to: 'expired' });
  if (order.payment_status === 'pending') {
    await setOrderPaymentStatus(client, STAFF_SCOPE, order.id, { from: 'pending', to: 'unpaid' });
    await recordChange(client, order, 'payment', {
      from: 'pending',
      to: 'unpaid',
      actor: SYSTEM,
      reason: PAYMENT_RELEASE_REASON,
    });
  }
  await releaseOrderReservation(client, STAFF_SCOPE, order.id, {
    reason: PAYMENT_RELEASE_REASON,
    actorId: null,
  });
  // FR-17f: operations hear of the lower total when the pool had reached its threshold.
  await leavePool(client, STAFF_SCOPE, order);
  await recordChange(client, order, 'order', {
    from: 'awaiting_payment',
    to: 'expired',
    actor: SYSTEM,
  });
  await notifyParties(client, order, PAYMENT_NOTIFICATIONS.expired);
  return true;
};

// --- Staff: late payments (FR-24d, FR-36h) --------------------------------------------------------

// The administrator brings an expired order back for a late payment that is still held. It fails
// when the stock is short.
export const reinstateLatePayment = async (client, actor, paymentId, { reason }) => {
  const orderId = await findPaymentOrderId(client, STAFF_SCOPE, paymentId);
  if (!orderId) {
    throw paymentNotFound();
  }
  const order = await lockOrderWithPool(client, STAFF_SCOPE, orderId, () =>
    lockOrderInScope(client, STAFF_SCOPE, orderId),
  );
  const payment = order && (await lockPayment(client, order.id, paymentId));
  if (!payment) {
    throw paymentNotFound();
  }
  if (payment.status !== 'succeeded' || payment.late_resolution !== 'refund_required') {
    throw conflict(
      'PAYMENT_NOT_REINSTATABLE',
      'Only a late payment waiting for a decision can be reinstated',
    );
  }
  if (order.order_status !== 'expired') {
    throw conflict('ORDER_NOT_REINSTATABLE', 'Only an order that expired unpaid can be reinstated');
  }
  if (await hasLiveRefund(client, payment.id)) {
    throw conflict('REFUND_IN_PROGRESS', 'A refund of this payment is already under way');
  }
  if (!(await reserveOrderStockInScope(client, STAFF_SCOPE, order.id, { actorId: actor.actorId }))) {
    throw conflict('STOCK_UNAVAILABLE', 'The listing no longer has enough stock for this order');
  }

  const admin = { type: 'user', id: actor.actorId };
  await setLateResolution(client, order.id, payment.id, {
    from: 'refund_required',
    to: 'reinstated',
  });
  await confirmPaidOrder(client, STAFF_SCOPE, order, payment, {
    from: 'expired',
    actor: admin,
    reason: 'late_payment_reinstated',
  });
  await rejoinPool(client, STAFF_SCOPE, order);
  await auditChange(client, actor, {
    action: 'payment.reinstate',
    entityType: 'payment',
    entityId: payment.id,
    reason,
    oldValues: { late_resolution: 'refund_required', order_status: 'expired' },
    newValues: { late_resolution: 'reinstated', order_status: 'confirmed' },
  });
  return findLatePaymentById(client, payment.id);
};

// --- Buyer reads ----------------------------------------------------------------------------------

// FR-40g: the buyer's own payment; anyone else, the farmer included, gets 404.
export const getBuyerPayment = async (client, buyerId, paymentId) => {
  const payment = await findBuyerPayment(client, buyerId, paymentId);
  if (!payment) {
    throw paymentNotFound();
  }
  return payment;
};

// FR-24a, FR-24b: applies what the gateway said (when it was asked) and shows where things stand.
export const verifyPayment = async (client, buyerId, paymentId, answer) => {
  const { outcome } = answer
    ? await applyGatewayAnswer(client, party(buyerId), paymentId, answer)
    : { outcome: OUTCOMES.duplicate };
  const payment = await getBuyerPayment(client, buyerId, paymentId);
  const order = await getOrder(client, buyerId, payment.order_id);
  return {
    outcome,
    payment,
    order: {
      id: order.id,
      order_number: order.order_number,
      order_status: order.order_status,
      payment_status: order.payment_status,
    },
  };
};
