import { totalCount } from '@/features/dashboards/farmerDashboard';

/** Helpers for the buyer home. The payload may lack a section; a missing section means no card, no chart, no list. */

// Shipments on their way to the buyer (backend/src/config/delivery.js ON_THE_WAY_STATUSES).
const ON_THE_WAY = ['picked_up', 'in_transit', 'delivery_attempted'];

/** Which stat cards the payload supports, in display order. */
export function buyerCards(data) {
  const cards = [];
  if (data?.orders?.counts) cards.push('awaitingPayment');
  if (data?.deliveries?.counts) cards.push('inDelivery');
  if (data?.conversations) cards.push('unread');
  if (data?.demand_requests?.counts) cards.push('demand');
  if (Array.isArray(data?.payments?.totals)) cards.push('payments');
  return cards;
}

/** Shipments on their way: a count of records, not money. */
export function inDeliveryCount(counts) {
  return ON_THE_WAY.reduce((sum, status) => sum + Number(counts?.[status] ?? 0), 0);
}

/** Open demand requests; the "demand requests" card shows this and the chart shows every status. */
export const openRequestCount = (counts) => Number(counts?.open ?? 0);

export { totalCount };
