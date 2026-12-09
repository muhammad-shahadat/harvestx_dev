import { z } from 'zod';
import { dhakaInputToIso, dhakaToday } from '@/lib/format';
import { MONEY_TEXT } from '@/features/admin/moneySchemas';

// Same limits as the server (backend/src/config/delivery.js and the validators in backend/src/validators). The server
// stays the authority; its 422 field errors are shown on the same fields. Messages are i18n keys.
export const MOBILE_NUMBER = /^(\+?88)?01[3-9]\d{8}$/;
export const PARTNER_NAME_MAX = 100;
export const VEHICLE_TYPE_MAX = 50;
export const VEHICLE_REG_MAX = 30;
export const PARTNER_NOTES_MAX = 1000;
export const REASON_MAX = 500;
export const NOTES_MAX = 1000;
export const MAX_PACKAGES = 100_000;
export const MAX_PICKUP_PHOTOS = 3;
export const MAX_ORDERS_PER_RUN = 50;
export const GRADES = ['A', 'B', 'C'];
export const ATTEMPT_KINDS = ['pickup', 'delivery'];
export const PROOF_METHODS = ['confirmation_code', 'photo', 'signature'];
export const FILE_PROOF_METHODS = ['photo', 'signature'];
export const CONFIRMATION_CODE_DIGITS = 6;

const noControl = (value) => !/\p{Cc}/u.test(value);
const noControlExceptLines = (value) => !/[^\P{Cc}\n\r\t]/u.test(value);
const QUANTITY_TEXT = /^\d{1,11}(\.\d{1,3})?$/;
const isZero = (v) => /^0+(\.0+)?$/.test(v);

const required = () => z.string().trim().min(1, 'validation.required');
const dateTime = () =>
  z
    .string()
    .min(1, 'validation.required')
    .refine((v) => dhakaInputToIso(v) !== '', 'validation.dateTime');
const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max, 'validation.tooLong')
    .refine(noControlExceptLines, 'validation.badCharacters');
const requiredText = (max) =>
  required()
    .max(max, 'validation.tooLong')
    .refine(noControlExceptLines, 'validation.badCharacters');
const futureTime = (now) => (v) => {
  const iso = dhakaInputToIso(v);
  return !iso || Date.parse(iso) > now.getTime();
};

// ---------------------------------------------------------------------------------------------------------------------
// Delivery plan (PUT /logistics/orders/:id/delivery-plan)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The charge is the only amount staff type; the total is the server's (never added here). Windows are typed as Dhaka
 * time. The pickup ends in the future; delivery starts no earlier than the pickup starts and ends no earlier than the
 * pickup ends. `now` is passed in so a test can fix it.
 */
export function deliveryPlanSchema(now = new Date()) {
  return z
    .object({
      delivery_charge: required().regex(MONEY_TEXT, 'validation.number'),
      pickup_start: dateTime(),
      pickup_end: dateTime(),
      delivery_start: dateTime(),
      delivery_end: dateTime(),
    })
    .superRefine((v, ctx) => {
      const [ps, pe, ds, de] = [v.pickup_start, v.pickup_end, v.delivery_start, v.delivery_end].map(
        dhakaInputToIso,
      );
      const bad = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });
      if (ps && pe && pe <= ps) bad('pickup_end', 'logistics.plan.errors.pickupEndBeforeStart');
      else if (pe && !futureTime(now)(v.pickup_end))
        bad('pickup_end', 'logistics.plan.errors.pickupEndPast');
      if (ps && ds && ds < ps) bad('delivery_start', 'logistics.plan.errors.deliveryBeforePickup');
      if (ds && de && de <= ds) bad('delivery_end', 'logistics.plan.errors.deliveryEndBeforeStart');
      else if (pe && de && de < pe)
        bad('delivery_end', 'logistics.plan.errors.deliveryEndBeforePickupEnd');
    });
}

export const emptyPlanForm = {
  delivery_charge: '',
  pickup_start: '',
  pickup_end: '',
  delivery_start: '',
  delivery_end: '',
};

/** Form fields by the name the server uses for them, so a 422 lands on the right input. */
export const PLAN_SERVER_FIELD = {
  delivery_charge: 'delivery_charge',
  pickup_window_start: 'pickup_start',
  pickup_window_end: 'pickup_end',
  delivery_window_start: 'delivery_start',
  delivery_window_end: 'delivery_end',
};
export const PLAN_FIELDS = Object.keys(PLAN_SERVER_FIELD);

export function toPlanBody(values) {
  return {
    delivery_charge: values.delivery_charge.trim(),
    pickup_window_start: dhakaInputToIso(values.pickup_start),
    pickup_window_end: dhakaInputToIso(values.pickup_end),
    delivery_window_start: dhakaInputToIso(values.delivery_start),
    delivery_window_end: dhakaInputToIso(values.delivery_end),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Delivery partner
// ---------------------------------------------------------------------------------------------------------------------

export const partnerSchema = z.object({
  name: requiredText(PARTNER_NAME_MAX),
  contact_phone: required().regex(MOBILE_NUMBER, 'validation.mobile'),
  vehicle_type: z
    .string()
    .trim()
    .max(VEHICLE_TYPE_MAX, 'validation.tooLong')
    .refine(noControl, 'validation.badCharacters'),
  vehicle_reg: z
    .string()
    .trim()
    .max(VEHICLE_REG_MAX, 'validation.tooLong')
    .refine(noControl, 'validation.badCharacters'),
  notes: optionalText(PARTNER_NOTES_MAX),
  is_active: z.boolean(),
});
export const PARTNER_FIELDS = [
  'name',
  'contact_phone',
  'vehicle_type',
  'vehicle_reg',
  'notes',
  'is_active',
];

export const partnerDefaults = (partner) => ({
  name: partner?.name ?? '',
  contact_phone: partner?.contact_phone ?? '',
  vehicle_type: partner?.vehicle_type ?? '',
  vehicle_reg: partner?.vehicle_reg ?? '',
  notes: partner?.notes ?? '',
  is_active: partner?.is_active ?? true,
});

/** Create sends the text fields (blank ones as null); an edit sends only what changed. */
export function toPartnerBody(values, partner) {
  const text = (v) => (v.trim() === '' ? null : v.trim());
  const full = {
    name: values.name.trim(),
    contact_phone: values.contact_phone.trim(),
    vehicle_type: text(values.vehicle_type),
    vehicle_reg: text(values.vehicle_reg),
    notes: text(values.notes),
  };
  if (!partner) return full;
  const changed = Object.fromEntries(
    Object.entries(full).filter(([key, value]) => (partner[key] ?? null) !== value),
  );
  if (values.is_active !== partner.is_active) changed.is_active = values.is_active;
  return changed;
}

// ---------------------------------------------------------------------------------------------------------------------
// Delivery run
// ---------------------------------------------------------------------------------------------------------------------

export const runSchema = z.object({
  partner_id: required(),
  run_date: required().refine((v) => /^20\d{2}-\d{2}-\d{2}$/.test(v), 'validation.date'),
  district_id: required(),
  vehicle_reg: z
    .string()
    .trim()
    .max(VEHICLE_REG_MAX, 'validation.tooLong')
    .refine(noControl, 'validation.badCharacters'),
});
export const RUN_FIELDS = ['partner_id', 'run_date', 'district_id', 'vehicle_reg', 'order_ids'];
export const emptyRunForm = { partner_id: '', run_date: '', district_id: '', vehicle_reg: '' };

/** A run cannot be dated before today in Dhaka (the server says RUN_DATE_PASSED). */
export const runDatePassed = (value, now = new Date()) => Boolean(value) && value < dhakaToday(now);

export function toRunBody(values, orderIds) {
  return {
    partner_id: values.partner_id,
    run_date: values.run_date,
    district_id: Number(values.district_id),
    ...(values.vehicle_reg.trim() ? { vehicle_reg: values.vehicle_reg.trim() } : {}),
    order_ids: orderIds,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Shipment steps
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Pickup record. The collected quantity is text with at most 3 decimals and above zero; the server works out the kg.
 * Handover evidence is a photo (checked by the caller, `photoCount`) or the farmer's acknowledgement.
 */
export function pickupRecordSchema(photoCount = 0) {
  return z
    .object({
      actual_quantity: required()
        .regex(QUANTITY_TEXT, 'validation.number')
        .refine((v) => !QUANTITY_TEXT.test(v) || !isZero(v), 'validation.positive'),
      package_count: required().refine(
        (v) => /^[1-9]\d*$/.test(v) && Number(v) <= MAX_PACKAGES,
        'logistics.pickup.errors.count',
      ),
      operator_grade: z.enum(GRADES, { message: 'validation.required' }),
      farmer_acknowledged: z.boolean(),
      notes: optionalText(NOTES_MAX),
    })
    .superRefine((v, ctx) => {
      if (!v.farmer_acknowledged && photoCount === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['farmer_acknowledged'],
          message: 'logistics.pickup.errors.evidence',
        });
      }
    });
}
export const emptyPickupForm = {
  actual_quantity: '',
  package_count: '',
  operator_grade: '',
  farmer_acknowledged: false,
  notes: '',
};
export const PICKUP_FIELDS = [
  'actual_quantity',
  'package_count',
  'operator_grade',
  'farmer_acknowledged',
  'notes',
  'evidence',
];

/** The multipart body of POST /logistics/shipments/:id/pickup-record. */
export function toPickupFormData(values, files) {
  const form = new FormData();
  form.append('actual_quantity', values.actual_quantity.trim());
  form.append('package_count', values.package_count.trim());
  form.append('operator_grade', values.operator_grade);
  form.append('farmer_acknowledged', values.farmer_acknowledged ? 'true' : 'false');
  if (values.notes.trim()) form.append('notes', values.notes.trim());
  for (const file of files) form.append('evidence', file);
  return form;
}

/** Failed attempt. A new time is needed unless this attempt is the last one the order allows (the server decides). */
export function failedAttemptSchema(now = new Date()) {
  return z
    .object({
      kind: z.enum(ATTEMPT_KINDS, { message: 'validation.required' }),
      reason: requiredText(REASON_MAX),
      rescheduled_to: z.string(),
    })
    .superRefine((v, ctx) => {
      if (v.rescheduled_to && dhakaInputToIso(v.rescheduled_to) === '') {
        ctx.addIssue({ code: 'custom', path: ['rescheduled_to'], message: 'validation.dateTime' });
      } else if (v.rescheduled_to && !futureTime(now)(v.rescheduled_to)) {
        ctx.addIssue({
          code: 'custom',
          path: ['rescheduled_to'],
          message: 'logistics.attempt.errors.past',
        });
      }
    });
}
export const emptyAttemptForm = (kind) => ({ kind, reason: '', rescheduled_to: '' });
export const ATTEMPT_FIELDS = ['kind', 'reason', 'rescheduled_to', 'evidence'];

export function toAttemptFormData(values, files) {
  const form = new FormData();
  form.append('kind', values.kind);
  form.append('reason', values.reason.trim());
  if (values.rescheduled_to) form.append('rescheduled_to', dhakaInputToIso(values.rescheduled_to));
  for (const file of files) form.append('evidence', file);
  return form;
}

/** Proof of receipt: the buyer's six-digit code, or a photo or signature picture. */
export function receiptProofSchema(fileCount = 0) {
  return z
    .object({
      method: z.enum(PROOF_METHODS, { message: 'validation.required' }),
      code: z.string().trim(),
    })
    .superRefine((v, ctx) => {
      if (
        v.method === 'confirmation_code' &&
        !new RegExp(`^\\d{${CONFIRMATION_CODE_DIGITS}}$`).test(v.code)
      ) {
        ctx.addIssue({ code: 'custom', path: ['code'], message: 'logistics.proof.errors.code' });
      }
      if (FILE_PROOF_METHODS.includes(v.method) && fileCount === 0) {
        ctx.addIssue({ code: 'custom', path: ['proof'], message: 'logistics.proof.errors.file' });
      }
    });
}
export const emptyProofForm = { method: 'confirmation_code', code: '' };
export const PROOF_FIELDS = ['method', 'code', 'proof'];

export function toProofFormData(values, files) {
  const form = new FormData();
  form.append('method', values.method);
  if (values.method === 'confirmation_code') form.append('code', values.code.trim());
  else for (const file of files) form.append('proof', file);
  return form;
}

/** Administrator's decision on a shipment in exception: a new time, or cancel the order with the refund decided. */
export function resolveSchema(now = new Date()) {
  return z
    .object({
      resolution: z.enum(['reschedule', 'cancel'], { message: 'validation.required' }),
      reason: requiredText(REASON_MAX),
      notes: optionalText(NOTES_MAX),
      rescheduled_to: z.string(),
      refund_amount: z.string().trim(),
      affects_product_value: z.boolean(),
    })
    .superRefine((v, ctx) => {
      if (v.resolution === 'reschedule') {
        if (!v.rescheduled_to)
          ctx.addIssue({
            code: 'custom',
            path: ['rescheduled_to'],
            message: 'validation.required',
          });
        else if (dhakaInputToIso(v.rescheduled_to) === '')
          ctx.addIssue({
            code: 'custom',
            path: ['rescheduled_to'],
            message: 'validation.dateTime',
          });
        else if (!futureTime(now)(v.rescheduled_to))
          ctx.addIssue({
            code: 'custom',
            path: ['rescheduled_to'],
            message: 'logistics.attempt.errors.past',
          });
      }
      if (v.resolution === 'cancel') {
        if (!v.refund_amount)
          ctx.addIssue({ code: 'custom', path: ['refund_amount'], message: 'validation.required' });
        else if (!MONEY_TEXT.test(v.refund_amount))
          ctx.addIssue({ code: 'custom', path: ['refund_amount'], message: 'validation.number' });
      }
    });
}
export const emptyResolveForm = {
  resolution: 'reschedule',
  reason: '',
  notes: '',
  rescheduled_to: '',
  refund_amount: '',
  affects_product_value: true,
};
export const RESOLVE_FIELDS = [
  'resolution',
  'reason',
  'notes',
  'rescheduled_to',
  'refund_amount',
  'affects_product_value',
];

export function toResolveBody(values) {
  const base = {
    resolution: values.resolution,
    reason: values.reason.trim(),
    ...(values.notes.trim() ? { notes: values.notes.trim() } : {}),
  };
  if (values.resolution === 'reschedule')
    return { ...base, rescheduled_to: dhakaInputToIso(values.rescheduled_to) };
  return {
    ...base,
    refund_amount: values.refund_amount.trim(),
    affects_product_value: values.affects_product_value,
  };
}

/** Mark "in transit" needs no text. */
export const IN_TRANSIT_BODY = { status: 'in_transit' };
/** Mark "delivered": no reason is needed, the server checks that a proof exists. */
export const DELIVERED_BODY = { status: 'delivered' };
