import { z } from 'zod';

// What each business setting accepts. Mirrors backend/src/config/businessSettings.js; the server stays the authority.
const whole = (min, max) => ({ type: 'number', scale: 0, min, max });
const pct = { type: 'number', scale: 2, min: 0, max: 100 };

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export const SETTING_RULES = {
  platform_charge: { type: 'charge' },
  commission_rate: { type: 'number', scale: 4, min: 0, max: 1 },
  acceptance_period_hours: whole(1, 720),
  change_confirm_period_hours: whole(1, 720),
  payment_period_hours: whole(1, 720),
  aggregation_deadline_hours: whole(1, 720),
  aggregation_wait_hours: whole(1, 720),
  inspection_period_hours: whole(1, 720),
  quantity_tolerance_pct: pct,
  max_failed_delivery_attempts: whole(1, 10),
  price_freshness_days: whole(1, 90),
  image_max_bytes: whole(1024, 10 * 1024 * 1024),
  image_max_count: whole(1, 10),
  image_allowed_types: { type: 'types' },
  'savings.default_sample_kg': { type: 'number', scale: 3, min: 0.001, max: 1000000 },
  'savings.min_listings': whole(1, 1000),
  'savings.weight_deduction_pct': pct,
  'savings.traditional_commission_pct': pct,
  'savings.traditional_transport_per_kg': { type: 'number', scale: 2, min: 0, max: 100000 },
  'savings.harvestx_commission_pct': { ...pct, nullable: true },
};

/** Plain decimal text with at most `scale` digits after the point, between min and max. Only a check; nothing is calculated. */
export function isDecimalText(text, { scale = 0, min = null, max = null } = {}) {
  if (typeof text !== 'string') return false;
  const pattern = scale > 0 ? new RegExp(`^(0|[1-9][0-9]*)(\\.[0-9]{1,${scale}})?$`) : /^(0|[1-9][0-9]*)$/;
  if (!pattern.test(text)) return false;
  const n = Number(text);
  return (min === null || n >= min) && (max === null || n <= max);
}

export const emptySettingForm = { value: '', mode: 'flat', amount: '', rate: '', types: [], reason: '' };

/** Form values that start from the current value of a setting. */
export function settingFormFor(key, current) {
  const form = { ...emptySettingForm };
  const rule = SETTING_RULES[key];
  if (!rule) return form;
  if (rule.type === 'charge' && current) {
    form.mode = current.mode;
    form.amount = current.amount ?? '';
    form.rate = current.rate ?? '';
  } else if (rule.type === 'types') {
    form.types = Array.isArray(current) ? current : [];
  } else {
    form.value = current === null || current === undefined ? '' : String(current);
  }
  return form;
}

/** The request `value` for the form, or `undefined` when it is not valid (the schema reports why). */
export function settingValueFromForm(key, form) {
  const rule = SETTING_RULES[key];
  if (!rule) return undefined;
  if (rule.type === 'types') {
    const types = IMAGE_TYPES.filter((type) => form.types.includes(type));
    return types.length > 0 ? types : undefined;
  }
  if (rule.type === 'charge') {
    if (form.mode === 'flat') {
      return isDecimalText(form.amount.trim(), { scale: 2, min: 0, max: 99999999.99 })
        ? { mode: 'flat', amount: form.amount.trim() }
        : undefined;
    }
    return isDecimalText(form.rate.trim(), { scale: 4, min: 0, max: 1 })
      ? { mode: 'percent', rate: form.rate.trim() }
      : undefined;
  }
  const text = form.value.trim();
  if (rule.nullable && text === '') return null;
  return isDecimalText(text, rule) ? text : undefined;
}

/** Which form field a bad value belongs to. */
function badField(key, form) {
  const rule = SETTING_RULES[key];
  if (rule?.type === 'types') return 'types';
  if (rule?.type === 'charge') return form.mode === 'flat' ? 'amount' : 'rate';
  return 'value';
}

/** The change form: a valid new value for this key, and a reason (required, at most 500 characters). */
export const settingChangeSchema = (key) =>
  z
    .object({
      value: z.string(),
      mode: z.enum(['flat', 'percent']),
      amount: z.string(),
      rate: z.string(),
      types: z.array(z.string()),
      reason: z.string().trim().min(1, 'validation.required').max(500, 'validation.tooLong'),
    })
    .superRefine((form, ctx) => {
      if (settingValueFromForm(key, form) === undefined) {
        ctx.addIssue({ code: 'custom', path: [badField(key, form)], message: 'catalogue.settings.valueInvalid' });
      }
    });
