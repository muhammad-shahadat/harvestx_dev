/** Helpers for the farmer home. The payload may lack a section; a missing section means no card, no chart, no list. */

/** Which stat cards the payload supports, in display order. */
export function farmerCards(data) {
  const cards = [];
  if (data?.orders?.counts) cards.push('requested');
  if (data?.listings?.counts) cards.push('live');
  if (data?.inquiries) cards.push('unread');
  if (Array.isArray(data?.payouts?.totals)) cards.push('payouts');
  if (data?.demand_offers?.counts) cards.push('offers');
  return cards;
}

/** `{ status: n }` -> rows for a bar chart, biggest status first. */
export function countRows(counts) {
  return Object.entries(counts ?? {})
    .map(([status, count]) => ({ status, count: Number(count) }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count);
}

/** Payout totals -> rows for a bar chart. Numbers here only draw the bars; text uses the server's string. */
export function payoutRows(totals) {
  return (totals ?? [])
    .map((row) => ({ status: row.status, amount: Number(row.total_amount), text: row.total_amount }))
    .filter((row) => row.amount > 0);
}

/** Sum of a counts object (a count of records, not money). */
export function totalCount(counts) {
  return Object.values(counts ?? {}).reduce((sum, n) => sum + Number(n), 0);
}
