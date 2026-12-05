// FR-22b, FR-22c, FR-25, FR-31d, API_PLAN decision 14. Stable codes; the client words them in
// Bengali or English.

// The values of the refund_status enum (FR-25d).
export const REFUND_STATUSES = ['requested', 'approved', 'processed', 'failed'];

export const REFUND_CATEGORIES = ['cancellation', 'shortage', 'complaint', 'late_payment', 'other'];

// What POST /admin/refunds may record. A cancellation refund comes only from an approved
// cancellation request, and a complaint refund from a complaint resolution (step 19): both need
// the row they belong to (CHECK constraints on refunds).
export const DIRECT_REFUND_CATEGORIES = ['shortage', 'late_payment', 'other'];

export const CANCELLATION_REQUEST_STATUSES = ['pending', 'approved', 'rejected'];

// Order payment states in which money is held for the order (FR-21b).
export const PAID_PAYMENT_STATUSES = ['paid', 'partially_refunded'];

// FR-22c: before pickup the goods are still with the farmer, so a cancelled order's stock goes
// back to the listing. Later the goods are on the way and operations deal with them.
export const RESTOCKABLE_DELIVERY_STATUSES = ['not_scheduled', 'scheduled', 'ready_for_pickup'];

// stock_reservations.release_reason when a paid order is cancelled.
export const CANCELLATION_RELEASE_REASON = 'order_cancelled_after_payment';

// What a gateway may answer to a refund request (paymentGatewayService.js). `pending` means it is
// still working on it: the refund stays approved and processing it again asks again.
export const REFUND_PROVIDER_STATUSES = ['processed', 'failed', 'pending'];

export const REFUND_REASON_MAX = 500;
export const FAILURE_REASON_MAX = 200;

// FR-25d, FR-37a. To the order's buyer.
export const REFUND_NOTIFICATIONS = {
  requested: 'refund.requested',
  approved: 'refund.approved',
  processed: 'refund.processed',
  failed: 'refund.failed',
};

// FR-22f, FR-37a. To the parties of the order.
export const CANCELLATION_NOTIFICATIONS = {
  requested: 'order.cancellation_requested',
  approved: 'order.cancellation_approved',
  rejected: 'order.cancellation_rejected',
};

// FR-22c: administrators holding `refunds` decide cancellation requests.
export const REFUND_STAFF_PERMISSION = 'refunds';
// FR-22c: operations stop the delivery of a paid order that was cancelled.
export const LOGISTICS_STAFF_PERMISSION = 'logistics';
// Decision 14: the farmer was paid more than the new net payable.
export const PAYOUT_STAFF_PERMISSION = 'payouts';

export const REFUND_STAFF_NOTIFICATIONS = {
  cancellationRequested: 'cancellation_request.created',
  deliveryCancelled: 'order.cancelled_after_payment',
  recoveryNeeded: 'settlement.recovery_needed',
};
