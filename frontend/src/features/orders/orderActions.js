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
 * @returns {string[]} values of ORDER_ACTIONS
 */
export function getOrderActions({ order, checkout, pickupRecord, aggregation } = {}) {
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
  if (isBuyer && adjustment && adjustment.buyer_decision === 'pending') {
    actions.push(A.DECIDE_ADJUSTMENT);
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

/** The actions that have a button, in the order the panel shows them. */
const BUILT = [
  A.PAY,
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

export const builtActions = (actions) => BUILT.filter((action) => actions.includes(action));
