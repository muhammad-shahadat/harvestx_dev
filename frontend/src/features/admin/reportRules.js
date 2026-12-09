import { dhakaToday } from '@/lib/format';

/** The table under a report shows this many rows at most; the file has them all. */
export const PREVIEW_ROWS = 200;
/** The server refuses a longer period (inclusive days). */
export const MAX_DAYS = 366;

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The date column each report is drawn by; `orders-by-district-crop` is already grouped by the server. */
export const REPORT_DATE_FIELD = {
  orders: 'created_at',
  payments: 'initiated_at',
  refunds: 'created_at',
  payouts: 'created_at',
};

/** The first rows, and how many there are in all. */
export function previewOf(items) {
  return { rows: items.slice(0, PREVIEW_ROWS), total: items.length, capped: items.length > PREVIEW_ROWS };
}

/** Days from `from` to `to`, both included (calendar days). NaN when either is not a date. */
export function daysCovered(from, to) {
  if (!DAY.test(from ?? '') || !DAY.test(to ?? '')) return Number.NaN;
  return (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
}

/** '' when the period is fine, else the i18n key of what is wrong. */
export function rangeProblem(from, to) {
  const days = daysCovered(from, to);
  if (Number.isNaN(days)) return 'adminPayouts.reports.errors.dates';
  if (days <= 0) return 'adminPayouts.reports.errors.order';
  if (days > MAX_DAYS) return 'adminPayouts.reports.errors.tooLong';
  return '';
}

/** The default period: the last 30 days up to today in Dhaka. */
export function defaultRange(now = new Date()) {
  const to = dhakaToday(now);
  const from = dhakaToday(new Date(now.getTime() - 29 * DAY_MS));
  return { from, to };
}

/** Rows counted per Dhaka day, oldest day first: `[{ day, count }]`. Used only to draw the line. */
export function countByDay(items, field) {
  const counts = new Map();
  for (const row of items) {
    const value = row[field];
    if (!value) continue;
    const time = new Date(value);
    if (Number.isNaN(time.getTime())) continue;
    const day = dhakaToday(time);
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, count]) => ({ day, count }));
}

/**
 * `orders-by-district-crop` rows as bars, one per district and crop, the biggest first and at most `limit`:
 * `[{ key, district, crop, orders }]`. Names are picked by the caller's language; the count is only drawn.
 */
export function districtCropBars(items, pick, limit = 12) {
  return items
    .map((row) => ({
      key: `${row.district_id}-${row.crop_id}`,
      district: pick({ name_bn: row.district_name_bn, name_en: row.district_name_en }),
      crop: pick({ name_bn: row.crop_name_bn, name_en: row.crop_name_en }),
      orders: Number(row.order_count) || 0,
    }))
    .sort((a, b) => b.orders - a.orders)
    .slice(0, limit);
}
