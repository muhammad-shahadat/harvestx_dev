import { z } from 'zod';
import { isDecimalText } from '@/features/admin/settingRules';

// Messages are i18n keys. Rules mirror backend/src/validators (adminMasterData, policy, promotion, priceEntry,
// deliveryCoverage, aggregation). The server stays the authority and its 422 field errors are shown on the same fields.
const name = z.string().trim().min(1, 'validation.required').max(100, 'validation.tooLong');
const decimal = (options, message = 'catalogue.decimalInvalid') =>
  z.string().trim().refine((text) => isDecimalText(text, options), message);
const optionalDecimal = (options) =>
  z.string().trim().refine((text) => text === '' || isDecimalText(text, options), 'catalogue.decimalInvalid');
const id = z.string().min(1, 'validation.required');

export const namesSchema = z.object({ name_bn: name, name_en: name });
export const cropSchema = namesSchema.extend({ is_active: z.boolean() });
export const aliasSchema = z.object({ alias: name, lang: z.enum(['bn', 'en']) });

const UNIT_CODE = /^[a-z][a-z0-9_]{0,39}$/;
export const unitSchema = (isNew) =>
  namesSchema.extend({
    code: isNew ? z.string().regex(UNIT_CODE, 'catalogue.units.codeInvalid') : z.string(),
    kg_equivalent: decimal({ scale: 4, min: 0.0001, max: 99999999.9999 }),
    is_active: z.boolean(),
  });

export const marketSchema = (isNew) =>
  namesSchema.extend({
    district_id: isNew ? id : z.string(),
    upazila_id: z.string(),
    is_dhaka_reference: z.boolean(),
    is_active: z.boolean(),
  });

export const policySchema = z.object({
  kind: z.enum(['cancellation', 'adjustment', 'settlement']),
  body_bn: z.string().trim().min(1, 'catalogue.policies.bothRequired').max(20000, 'validation.tooLong'),
  body_en: z.string().trim().min(1, 'catalogue.policies.bothRequired').max(20000, 'validation.tooLong'),
});

export const promotionSchema = z
  .object({
    name,
    kind: z.enum(['percent', 'fixed']),
    value: decimal({ scale: 2, min: 0.01, max: 99999999.99 }),
    starts_at: z.string().min(1, 'validation.dateTime'),
    ends_at: z.string().min(1, 'validation.dateTime'),
    district_id: z.string(),
    crop_id: z.string(),
    min_subtotal: optionalDecimal({ scale: 2, min: 0, max: 99999999.99 }),
    is_active: z.boolean(),
  })
  .superRefine((form, ctx) => {
    if (form.kind === 'percent' && isDecimalText(form.value, { scale: 2 }) && Number(form.value) > 100) {
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'catalogue.promotions.percentTooHigh' });
    }
    if (form.starts_at && form.ends_at && form.ends_at <= form.starts_at) {
      ctx.addIssue({ code: 'custom', path: ['ends_at'], message: 'catalogue.promotions.endAfterStart' });
    }
  });

export const priceEntrySchema = (isEdit) =>
  z.object({
    price_type: z.enum(['retail', 'farm_gate']),
    crop_id: id,
    market_id: id,
    price: decimal({ scale: 2, min: 0.01, max: 99999999.99 }),
    unit_id: id,
    observed_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'validation.date'),
    source: z.string().trim().min(1, 'validation.required').max(200, 'validation.tooLong'),
    reason: isEdit ? z.string().trim().min(1, 'validation.required').max(500, 'validation.tooLong') : z.string(),
  });

export const serviceAreaSchema = (isNew) =>
  z.object({
    district_id: isNew ? id : z.string(),
    upazila_id: z.string(),
    supports_pickup: z.boolean(),
    supports_delivery: z.boolean(),
    is_active: z.boolean(),
  });

export const routeSchema = (isNew) =>
  z
    .object({
      origin_district_id: isNew ? id : z.string(),
      destination_district_id: isNew ? id : z.string(),
      base_fee: optionalDecimal({ scale: 2, min: 0, max: 99999999.99 }),
      is_active: z.boolean(),
    })
    .superRefine((form, ctx) => {
      if (isNew && form.origin_district_id && form.origin_district_id === form.destination_district_id) {
        ctx.addIssue({ code: 'custom', path: ['destination_district_id'], message: 'catalogue.coverage.sameDistrict' });
      }
    });

export const thresholdSchema = z.object({
  district_id: id,
  crop_id: id,
  min_kg: decimal({ scale: 3, min: 0.001, max: 99999999.999 }),
  reason: z.string().trim().max(500, 'validation.tooLong'),
});

/** The fields of `values` that differ from `record` (compared as text); used for PATCH bodies. */
export function changedBody(values, record, fields) {
  const body = {};
  for (const field of fields) {
    const before = record?.[field] ?? '';
    const now = values[field];
    if (typeof now === 'boolean' ? now !== Boolean(record?.[field]) : String(now ?? '') !== String(before)) {
      body[field] = values[field];
    }
  }
  return body;
}

/**
 * PATCH only what changed. With no change there is nothing to send (the server refuses an empty body).
 * Options: extra = changes the caller decides; attach = sent along only when something changed (a reason);
 * numbers = fields sent as numbers (ids).
 */
export function savePatch(mutation, record, values, fields, { extra = {}, attach = {}, numbers = [] } = {}) {
  const body = { ...changedBody(values, record, fields), ...extra };
  for (const field of numbers) if (field in body) body[field] = Number(body[field]);
  return Object.keys(body).length === 0 ? Promise.resolve() : mutation.mutateAsync({ id: record.id, ...body, ...attach });
}
