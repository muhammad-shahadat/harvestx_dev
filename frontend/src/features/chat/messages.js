// Helpers for the message cache. Message ids are bigint text: compare them as BigInt, never as Number.

/** Sort order for newest first. */
export const byIdDesc = (a, b) => {
  const x = BigInt(a.id);
  const y = BigInt(b.id);
  if (x === y) return 0;
  return x < y ? 1 : -1;
};

/**
 * Puts `message` into page 1 of an infinite-query result (newest first). Does nothing when the message is already
 * in any page, so a socket event and an HTTP answer for the same message never make two rows.
 */
export function insertMessage(data, message) {
  if (!data || data.pages.length === 0) return data;
  if (data.pages.some((page) => page.items.some((m) => m.id === message.id))) return data;
  const [first, ...rest] = data.pages;
  return { ...data, pages: [{ ...first, items: [message, ...first.items].sort(byIdDesc) }, ...rest] };
}

/** All loaded pages as one list, oldest first (the order the thread shows), each message once. */
export function flattenMessages(data) {
  const seen = new Set();
  const newestFirst = [];
  for (const page of data?.pages ?? []) {
    for (const message of page.items) {
      if (seen.has(message.id)) continue;
      seen.add(message.id);
      newestFirst.push(message);
    }
  }
  return newestFirst.reverse();
}

/** Public name of the other party: the business name when there is one, else the full name. */
export const partyName = (party) => party?.business_name || party?.full_name || '';
