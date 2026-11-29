import { isDecimalText, MONEY_MAX } from '../utils/decimalText.js';

// What multer will hold in memory for one file; image_max_bytes may not go above it.
export const IMAGE_HARD_MAX_BYTES = 10 * 1024 * 1024;
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

// Each rule checks a request value and turns it into the JSON text to store. Numbers arrive as
// text and are stored as jsonb numbers, like the seeded rows, so SQL readers see one type. The
// checked text is already valid JSON number syntax, so no float is involved.
const number = (options, description) => ({
  accepts: (value) => isDecimalText(value, options),
  toJson: (value) => value,
  message: `Value must be ${description}, sent as text`,
});

const whole = (min, max) => number({ min, max }, `a whole number from ${min} to ${max}`);
const percent = number({ scale: 2, min: '0', max: '100' }, 'a percentage from 0 to 100');
const fraction = number({ scale: 4, min: '0', max: '1' }, 'a fraction from 0 to 1');

const nullable = (rule) => ({
  accepts: (value) => value === null || rule.accepts(value),
  toJson: (value) => (value === null ? 'null' : rule.toJson(value)),
  message: `${rule.message}, or null`,
});

const hasExactKeys = (value, keys) =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.keys(value).sort().join() === [...keys].sort().join();

// Schema plan §9.5: a flat amount per order, or a share of the subtotal.
const platformCharge = {
  accepts: (value) =>
    (hasExactKeys(value, ['mode', 'amount']) &&
      value.mode === 'flat' &&
      isDecimalText(value.amount, { scale: 2, min: '0', max: MONEY_MAX })) ||
    (hasExactKeys(value, ['mode', 'rate']) &&
      value.mode === 'percent' &&
      isDecimalText(value.rate, { scale: 4, min: '0', max: '1' })),
  toJson: (value) =>
    value.mode === 'flat'
      ? `{"mode": "flat", "amount": ${value.amount}}`
      : `{"mode": "percent", "rate": ${value.rate}}`,
  message:
    'Value must be {"mode": "flat", "amount": "<BDT>"} or {"mode": "percent", "rate": "<0 to 1>"}',
};

const imageTypes = {
  accepts: (value) =>
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((type) => IMAGE_TYPES.includes(type)) &&
    new Set(value).size === value.length,
  toJson: (value) => JSON.stringify(value),
  message: `Value must be a list of distinct types from: ${IMAGE_TYPES.join(', ')}`,
};

const hours = whole('1', '720');

// The keys seeded in seed.sql (FR-38a, FR-10a, FR-10f, FR-34d, FR-42b to FR-42d). No other key
// may be created: code reads these by name.
export const BUSINESS_SETTINGS = new Map([
  ['platform_charge', platformCharge],
  ['commission_rate', fraction],
  ['acceptance_period_hours', hours],
  ['change_confirm_period_hours', hours],
  ['payment_period_hours', hours],
  ['aggregation_deadline_hours', hours],
  ['aggregation_wait_hours', hours],
  ['inspection_period_hours', hours],
  ['quantity_tolerance_pct', percent],
  ['max_failed_delivery_attempts', whole('1', '10')],
  ['price_freshness_days', whole('1', '90')],
  ['image_max_bytes', whole('1024', String(IMAGE_HARD_MAX_BYTES))],
  ['image_max_count', whole('1', '10')],
  ['image_allowed_types', imageTypes],
  [
    'savings.default_sample_kg',
    number({ scale: 3, min: '0.001', max: '1000000' }, 'a weight in kg above 0'),
  ],
  ['savings.min_listings', whole('1', '1000')],
  ['savings.weight_deduction_pct', percent],
  ['savings.traditional_commission_pct', percent],
  [
    'savings.traditional_transport_per_kg',
    number({ scale: 2, min: '0', max: '100000' }, 'an amount in BDT per kg'),
  ],
  // Null means "use commission_rate" (FR-42d).
  ['savings.harvestx_commission_pct', nullable(percent)],
]);
