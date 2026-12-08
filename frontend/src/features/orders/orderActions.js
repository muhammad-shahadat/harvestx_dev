import {
  RECEIPT_CODE_STATUSES,
  isDifferenceDue,
  isExcessPending,
} from '@/features/fulfilment/deliveryDecisions';
import { ROLES } from '@/lib/constants';

/** Order statuses where the order can still be cancelled directly (the backend's PRE_PAYMENT_STATUSES). */
export const PRE_PAYMENT_STATUSES = [
  'requested',
  'changes_proposed',
  'awaiting_aggregation',
  'awaiting_payment',
];

/** Payment statuses that count as paid for a cancellation request (the backend's PAID_PAYMENT_STATUSES). */
const PAID_PAYMENT_STATUSES = ['paid', 'partially_refunded'];

/** Every action the panel can offer. The ones without a button yet are drawn by the steps that build them. */
export const ORDER_ACTIONS = Object.freeze({
  ACCEPT: 'accept',
  REJECT: 'reject',
  PROPOSE_CHANGES: 'proposeChanges',
  CANCEL: 'cancel',
  CONFIRM_CHANGES: 'confirmChanges',
  DECLINE_CHANGES: 'declineChanges',
  PAY: 'pay',
  SHORTFALL_CHOICE: 'shortfallChoice',
  DECIDE_ADJUSTMENT: 'decideAdjustment',
  REQUEST_CANCELLATION: 'requestCancellation',
  PAY_DIFFERENCE: 'payDifference',
  SHOW_RECEIPT_CODE: 'showReceiptCode',
  ACCEPT_DELIVERY: 'acceptDelivery',
  REPORT_PROBLEM: 'reportProblem',
});

const A = ORDER_ACTIONS;

/**
 * The actions the signed-in party may take on an order, from what the server sent. Pure: no fetching, no money.
 * The server still refuses anything not allowed and its message is shown; this only decides what to offer.
 *
 * @param {object} args
 * @param {object} args.order GET /orders/:id
 * @param {object} [args.checkout] GET /orders/:id/checkout (buyer, awaiting payment): `payment_in_progress`, `enabled`
 * @param {object} [args.pickupRecord] GET /orders/:id/pickup-record: `quantity_adjustment`
 * @param {object} [args.aggregation] GET /orders/:id/aggregation: `shortfall`
 * @param {object[]} [args.payments] items of GET /orders/:id/payments (buyer): tells whether the difference is paid
 * @param {number} [args.now] the clock in ms, for the inspection period (default: now)
 * @returns {string[]} values of ORDER_ACTIONS
 */
export function getOrderActions({
  order,
  checkout,
  pickupRecord,
  aggregation,
  payments,
  now = Date.now(),
} = {}) {
  if (!order) return [];
  const isFarmer = order.my_role === ROLES.FARMER;
  const isBuyer = order.my_role === ROLES.BUYER;
  const status = order.order_status;
  const actions = [];

  // A payment attempt that is open (or a pending payment) blocks cancelling; paying resumes it.
  const paymentOpen = order.payment_status === 'pending' || checkout?.payment_in_progress === true;

  if (isFarmer && status === 'requested') {
    actions.push(A.ACCEPT, A.REJECT, A.PROPOSE_CHANGES);
  }

  if (isBuyer && status === 'changes_proposed' && order.pending_change) {
    actions.push(A.CONFIRM_CHANGES, A.DECLINE_CHANGES);
  }

  if (isBuyer && status === 'awaiting_payment' && order.payment_status !== 'paid') {
    // Without the checkout read the buyer may still open the payment page, which says why it is blocked.
    if (!checkout || checkout.enabled || checkout.payment_in_progress) actions.push(A.PAY);
  }

  if (isBuyer && aggregation?.shortfall?.can_choose === true) {
    actions.push(A.SHORTFALL_CHOICE);
  }

  const adjustment = pickupRecord?.quantity_adjustment;
  if (isBuyer && isExcessPending(adjustment)) {
    actions.push(A.DECIDE_ADJUSTMENT);
  }
  // The buyer agreed to the extra; the difference is paid before the goods ship.
  if (
    isBuyer &&
    status === 'confirmed' &&
    order.delivery_status !== 'delivered' &&
    isDifferenceDue(adjustment, payments)
  ) {
    actions.push(A.PAY_DIFFERENCE);
  }

  // The code for the delivery person, while the goods are on their way.
  if (isBuyer && status === 'confirmed' && RECEIPT_CODE_STATUSES.includes(order.delivery_status)) {
    actions.push(A.SHOW_RECEIPT_CODE);
  }

  // After delivery the buyer accepts or reports a problem, until the inspection period ends.
  if (isInspectionOpen(order, now)) {
    actions.push(A.ACCEPT_DELIVERY, A.REPORT_PROBLEM);
  }

  // Before payment either party may cancel; a farmer whose request is still unanswered rejects instead.
  const cancellable =
    PRE_PAYMENT_STATUSES.includes(status) &&
    order.payment_status === 'unpaid' &&
    !paymentOpen &&
    !(isFarmer && status === 'requested');
  if (cancellable) actions.push(A.CANCEL);

  // After payment, before delivery, a party asks and an administrator decides. One request at a time.
  if (
    status === 'confirmed' &&
    PAID_PAYMENT_STATUSES.includes(order.payment_status) &&
    order.delivery_status !== 'delivered' &&
    !paymentOpen
  ) {
    actions.push(A.REQUEST_CANCELLATION);
  }

  return actions;
}

/** The delivery has arrived, the buyer has not answered yet and the inspection period has not ended. */
export function isInspectionOpen(order, now = Date.now()) {
  if (
    !order ||
    order.my_role !== ROLES.BUYER ||
    order.order_status !== 'confirmed' ||
    order.delivery_status !== 'delivered' ||
    order.acceptance_status !== 'pending'
  ) {
    return false;
  }
  return !order.inspection_ends_at || Date.parse(order.inspection_ends_at) > now;
}

/** The actions that have a button, in the order the panel shows them. */
const BUILT = [
  A.PAY,
  A.DECIDE_ADJUSTMENT,
  A.PAY_DIFFERENCE,
  A.ACCEPT_DELIVERY,
  A.REPORT_PROBLEM,
  A.SHOW_RECEIPT_CODE,
  A.ACCEPT,
  A.REJECT,
  A.PROPOSE_CHANGES,
  A.CONFIRM_CHANGES,
  A.DECLINE_CHANGES,
  A.SHORTFALL_CHOICE,
  A.CANCEL,
  A.REQUEST_CANCELLATION,
];

/**
 * Whether the buyer's payments section has anything to look at: the order was paid at some point, is waiting for
 * payment, or ended without it (a failed attempt can sit behind an expired order). The server answers 404 to anyone
 * but the buyer, so the farmer never asks.
 */
export function showsPaymentRecords(order) {
  if (!order || order.my_role !== ROLES.BUYER) return false;
  return (
    order.payment_status !== 'unpaid' ||
    ['awaiting_payment', 'cancelled', 'expired'].includes(order.order_status)
  );
}

/**
 * Actions the server refuses to a suspended account (accepting, proposing and confirming reserve or commit stock).
 * Rejecting, declining, cancelling and answering the shortfall question stay open.
 */
export const NEEDS_ACTIVE_ACCOUNT = [A.ACCEPT, A.PROPOSE_CHANGES, A.CONFIRM_CHANGES];

/** Buttons that are drawn but switched off until the step that builds them (the complaint form is FE-Step 19). */
export const DISABLED_ACTIONS = [A.REPORT_PROBLEM];

export const builtActions = (actions) => BUILT.filter((action) => actions.includes(action));
