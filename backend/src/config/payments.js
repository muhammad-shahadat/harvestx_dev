// FR-23 to FR-24, API_PLAN decision 3, decision 5, decision 7. Stable codes; the client words them
// in Bengali or English.

// The policies a buyer confirms before paying (FR-23d, FR-28g). The settlement policy is the
// farmer's (FR-31e).
export const BUYER_POLICY_KINDS = ['cancellation', 'adjustment'];

// FR-39b: every amount is BDT (payments.currency allows nothing else).
export const PAYMENT_CURRENCY = 'BDT';

// payment_txn_status values a gateway may report for one payment.
export const PROVIDER_STATUSES = ['pending', 'succeeded', 'failed', 'cancelled', 'not_found'];

// An attempt the gateway has not answered for yet (partial unique index payments_one_open).
export const OPEN_PAYMENT_STATUSES = ['initiated', 'pending'];

// A gateway call may wait on the network; it never runs inside a transaction.
export const GATEWAY_TIMEOUT_MS = 15_000;

// FR-24c: an attempt still `initiated` this long after it was written never reached the gateway
// (the server stopped between COMMIT and the call), so a retry may close it.
export const START_GRACE_MINUTES = 2;

// API_PLAN decision 7. The attempt number makes each payment's documents unique.
export const DOCUMENT_PREFIXES = { invoice: 'INV', receipt: 'RCT' };

// Why stock went back, or was taken again (stock_reservations.release_reason).
export const PAYMENT_RELEASE_REASON = 'payment_period_ended';

export const LATE_RESOLUTIONS = ['refund_required', 'reinstated', 'refunded'];

// FR-37a. To the buyer and farmer of an order.
export const PAYMENT_NOTIFICATIONS = {
  // The order is paid and confirmed (also after a late payment was reinstated).
  paid: 'order.paid',
  // An attempt failed or was cancelled; the order still awaits payment (FR-24f).
  failed: 'payment.failed',
  // FR-24d: paid after the order ended and could not be reinstated; a refund follows.
  lateRefundRequired: 'payment.late_refund_required',
  // FR-23g: the payment period ended unpaid.
  expired: 'order.payment_expired',
};

// FR-24d, FR-35c: to administrators holding `refunds`.
export const LATE_PAYMENT_STAFF_PERMISSION = 'refunds';
// FR-24a, FR-35c: a gateway answer that did not match; to administrators holding `reconciliation`.
export const DISCREPANCY_STAFF_PERMISSION = 'reconciliation';
export const PAYMENT_STAFF_NOTIFICATIONS = {
  lateReceived: 'payment.late_received',
  discrepancy: 'payment.discrepancy',
};

// What applying one gateway answer did. Returned to the webhook caller and used by verify.
export const OUTCOMES = {
  applied: 'applied',
  pending: 'pending',
  closed: 'closed',
  late: 'late',
  refused: 'refused',
  duplicate: 'duplicate',
  ignored: 'ignored',
};

// The text kept in payment_webhook_events.processing_error when an answer was refused.
export const MISMATCH_ERROR = 'PAYMENT_MISMATCH';

export const LIST_REASON_MAX = 500;
