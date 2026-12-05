// FR-16 to FR-18. Stable codes; the client words them in Bengali or English.

export const POOL_STATUSES = ['collecting', 'reached', 'closed'];
export const SHORTFALL_CHOICES = ['wait', 'cancel'];

// FR-37a. To the buyer and farmer of an order.
export const AGGREGATION_ORDER_NOTIFICATIONS = {
  // The threshold was reached, or removed: the order moves to Awaiting Payment.
  confirmed: 'order.aggregation_confirmed',
  // FR-18b: the deadline passed short of the threshold; the buyer chooses to wait or cancel.
  shortfall: 'order.aggregation_shortfall',
  // FR-18c: the buyer chose to wait.
  waiting: 'order.aggregation_waiting',
  // The wait or the answer period ended short of the threshold.
  expired: 'order.aggregation_expired',
};

// FR-17c, FR-17f. To operations staff holding `logistics`.
export const AGGREGATION_STAFF_PERMISSION = 'logistics';
export const AGGREGATION_STAFF_NOTIFICATIONS = {
  reached: 'aggregation.threshold_reached',
  reduced: 'aggregation.pool_reduced',
  // FR-24d: a late payment brought an expired order of the pool back.
  restored: 'aggregation.pool_restored',
};

// Why a pooled order's held stock went back to the listing (stock_reservations.release_reason).
export const SHORTFALL_RELEASE_REASONS = {
  cancel: 'aggregation_shortfall_cancelled',
  expired: 'aggregation_shortfall_expired',
};
