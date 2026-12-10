// The business settings an order copies into its snapshot (FR-38b). Later steps read deadlines
// and charges from the snapshot, so a setting changed after the order never applies to it.
export const ORDER_SETTING_KEYS = [
  'platform_charge',
  'commission_rate',
  'acceptance_period_hours',
  'change_confirm_period_hours',
  'payment_period_hours',
  'aggregation_deadline_hours',
  'aggregation_wait_hours',
  'inspection_period_hours',
  'quantity_tolerance_pct',
  'max_failed_delivery_attempts',
];

// The policies a snapshot names (FR-22a, FR-28g, FR-31f).
export const POLICY_KINDS = ['cancellation', 'adjustment', 'settlement'];

// The values of the order_status and payment_status enums, for query filters.
export const ORDER_STATUSES = [
  'requested',
  'changes_proposed',
  'awaiting_aggregation',
  'awaiting_payment',
  'confirmed',
  'completed',
  'cancellation_requested',
  'cancelled',
  'rejected',
  'expired',
];
export const PAYMENT_STATUSES = ['unpaid', 'pending', 'paid', 'partially_refunded', 'refunded'];

export const NOTE_MAX = 1000;
export const REASON_MAX = 500;

// numeric(14,3)
export const QUANTITY_MAX = '99999999999.999';

export const ORDER_REQUESTED_NOTIFICATION = 'order.requested';

// FR-37a. Stable type codes; the client words them in Bengali or English.
export const ORDER_NOTIFICATIONS = {
  accepted: 'order.accepted',
  rejected: 'order.rejected',
  changesProposed: 'order.changes_proposed',
  changesConfirmed: 'order.changes_confirmed',
  changesDeclined: 'order.changes_declined',
  cancelled: 'order.cancelled',
  expired: 'order.expired',
  changesExpired: 'order.changes_expired',
};

// FR-26c, FR-26d, FR-37a. To the buyer (charge, total and delivery window) and to the farmer
// (pickup window only).
export const DELIVERY_PLAN_NOTIFICATIONS = {
  set: 'order.delivery_plan_set',
  updated: 'order.delivery_plan_updated',
};

// FR-26c: operations plan an order once both sides have agreed to it (FR-19e), while it waits for
// its district total or for payment. Earlier, the terms may still change; later, it is paid.
export const PLANNABLE_STATUSES = ['awaiting_aggregation', 'awaiting_payment'];

// FR-35d: the operations queues of GET /logistics/orders (logisticsOrderModel.js).
export const LOGISTICS_STAGES = ['awaiting_plan', 'awaiting_assignment'];

// FR-22b: before payment an order can be cancelled directly. After payment it takes a
// cancellation request (step 17).
export const PRE_PAYMENT_STATUSES = [
  'requested',
  'changes_proposed',
  'awaiting_aggregation',
  'awaiting_payment',
];
