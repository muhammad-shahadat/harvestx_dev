// Status tabs of the farmer's list. `statuses` are the listing statuses a tab holds; "all" holds every one.
export const LISTING_TABS = [
  { key: 'all', statuses: null },
  { key: 'live', statuses: ['live'] },
  { key: 'pending', statuses: ['pending_approval'] },
  { key: 'drafts', statuses: ['draft'] },
  { key: 'needsChanges', statuses: ['changes_requested'] },
  { key: 'paused', statuses: ['paused'] },
  { key: 'archived', statuses: ['archived'] },
];

export function tabMatches(tabKey, status) {
  const tab = LISTING_TABS.find((x) => x.key === tabKey);
  return !tab?.statuses || tab.statuses.includes(status);
}

/** The farmer's total for a tab, from the dashboard's `listings.counts`; null while it is not loaded. */
export function tabCount(tabKey, counts) {
  if (!counts) return null;
  const tab = LISTING_TABS.find((x) => x.key === tabKey);
  const values = tab?.statuses ? tab.statuses.map((s) => counts[s] ?? 0) : Object.values(counts);
  return values.reduce((sum, n) => sum + n, 0);
}
