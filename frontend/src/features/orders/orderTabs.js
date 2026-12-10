// The server filters /orders by ONE order status, so every tab is one status. "All" sends none, and "Other" is a
// select over the statuses that have no tab of their own.
export const ORDER_TABS = [
  'all',
  'requested',
  'awaiting_payment',
  'confirmed',
  'completed',
  'cancelled',
];
export const OTHER_STATUSES = [
  'changes_proposed',
  'awaiting_aggregation',
  'cancellation_requested',
  'rejected',
  'expired',
];
const ORDER_STATUSES = [...ORDER_TABS.slice(1), ...OTHER_STATUSES];

/** The `status` value of the URL when it is a real order status, else null (the "All" tab). */
export function statusFromParam(value) {
  return ORDER_STATUSES.includes(value) ? value : null;
}

/** Which tab a status belongs to: its own tab, or 'other'. */
export function tabOf(status) {
  if (!status) return 'all';
  return ORDER_TABS.includes(status) ? status : 'other';
}
