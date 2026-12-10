import { totalCount } from '@/features/dashboards/farmerDashboard';

/**
 * The admin payload holds only the sections the admin may open. Each entry says how to read its number
 * (`count` or a `counts` object) and where its queue lives. A section the server left out gives no card.
 */
const SECTIONS = [
  { key: 'pending_approvals', to: '/admin/applications', read: (s) => s.count },
  { key: 'flagged_images', to: '/admin/flagged-images', read: (s) => s.count },
  { key: 'reports', to: '/admin/reports', read: (s) => s.count },
  { key: 'open_complaints', to: '/admin/complaints', read: (s) => s.count },
  { key: 'payment_discrepancies', to: '/admin/reconciliation', read: (s) => s.count },
  { key: 'refunds', to: '/admin/refunds', read: (s) => openCount(s.counts, ['processed']) },
  { key: 'payouts', to: '/admin/payouts', read: (s) => openCount(s.counts, ['paid']) },
];

/** Records still needing somebody: every status except the finished ones. */
function openCount(counts, finished) {
  const rest = Object.fromEntries(Object.entries(counts ?? {}).filter(([status]) => !finished.includes(status)));
  return totalCount(rest);
}

/** Cards for the sections present in the payload, in display order: `{ key, count, to }`. */
export function adminCards(data) {
  return SECTIONS.filter(({ key }) => data?.[key] != null)
    .map(({ key, to, read }) => ({ key, to, count: Number(read(data[key]) ?? 0) }));
}

/** Queue sizes for the bar chart: the same numbers as the cards, biggest first, empty queues left out. */
export function queueRows(data) {
  return adminCards(data)
    .map(({ key, count }) => ({ status: key, count }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count);
}

/** Aggregation pools by status (only when the payload has `aggregation_progress`). */
export function poolRows(data) {
  return Object.entries(data?.aggregation_progress?.counts ?? {})
    .map(([status, count]) => ({ status, count: Number(count) }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count);
}
