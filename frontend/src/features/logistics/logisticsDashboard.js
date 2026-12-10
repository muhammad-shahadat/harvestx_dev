import { countRows } from '@/features/dashboards/farmerDashboard';

/**
 * The logistics payload gives counts by status, not by date, so "runs today" is not built. A section the server left out
 * gives no card. Each card says how to read its number and where its queue lives.
 */
const CARDS = [
  {
    key: 'awaiting_delivery_plan',
    to: '/logistics/orders?stage=awaiting_plan',
    read: (s) => s.count,
  },
  {
    key: 'awaiting_assignment',
    to: '/logistics/orders?stage=awaiting_assignment',
    read: (s) => s.count,
  },
  {
    key: 'delivery_exceptions',
    to: '/logistics/shipments?status=delivery_exception',
    read: (s) => s.count,
  },
  { key: 'pickups', to: '/logistics/shipments?status=scheduled', read: (s) => s.count },
  { key: 'threshold_notices', to: '/logistics/pools?status=reached', read: (s) => s.unread_count },
];

/** `{ key, to, count }` for each section present in the payload, in display order. */
export function logisticsCards(data) {
  return CARDS.filter(({ key }) => data?.[key] != null).map(({ key, to, read }) => ({
    key,
    to,
    count: Number(read(data[key]) ?? 0),
  }));
}

/** Runs by status for the bar chart (the counts the payload has), biggest first. */
export const runRows = (data) => countRows(data?.pickups?.run_counts);

/** Shipments by status for the bar chart. */
export const shipmentRows = (data) => countRows(data?.shipments?.counts);
