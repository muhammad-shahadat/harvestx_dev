import { z } from 'zod';
import { dhakaToday } from '@/lib/format';

// Same shapes the server takes (backend/src/validators/orderValidator.js): text, no leading zeros, 3 decimals for a
// quantity and 2 for a price. The server stays the authority.
const QUANTITY = /^(0|[1-9]\d{0,10})(\.\d{1,3})?$/;
const PRICE = /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/;
const DATE = /^20\d{2}-\d{2}-\d{2}$/;
export const NOTE_MAX = 1000;

const isZero = (v) => /^0+(\.0+)?$/.test(v);
const noControlExceptLines = (value) => !/[^\P{Cc}\n\r\t]/u.test(value);

/** Compares two decimal texts without turning them into floats. Returns -1, 0 or 1. */
export function compareDecimal(a, b) {
  const split = (value) => {
    const [whole, fraction = ''] = String(value).trim().split('.');
    return [whole.replace(/^0+(?=\d)/, ''), fraction];
  };
  const [aw, af] = split(a);
  const [bw, bf] = split(b);
  if (aw.length !== bw.length) return aw.length > bw.length ? 1 : -1;
  if (aw !== bw) return aw > bw ? 1 : -1;
  const width = Math.max(af.length, bf.length);
  const [ap, bp] = [af.padEnd(width, '0'), bf.padEnd(width, '0')];
  if (ap === bp) return 0;
  return ap > bp ? 1 : -1;
}

/** The earliest delivery date the form accepts: today in Dhaka, or the harvest date when that is later. */
export function earliestDeliveryDate(availableOn, today = dhakaToday()) {
  return availableOn && availableOn > today ? availableOn : today;
}

/**
 * Order form rules. `terms` come from the listing: { min_purchase_quantity, available_quantity, availability_date,
 * asking_price }. A listing with no asking price needs a proposed price. `today` is today in Dhaka (YYYY-MM-DD).
 * Messages are i18n keys.
 */
export function createOrderSchema(terms = {}, today = dhakaToday()) {
  const minQuantity = terms.min_purchase_quantity ?? null;
  const maxQuantity = terms.available_quantity ?? null;
  const priceRequired = terms.asking_price === null || terms.asking_price === undefined;
  return z.object({
    quantity: z
      .string()
      .trim()
      .min(1, 'validation.required')
      .regex(QUANTITY, 'validation.number')
      .refine((v) => !isZero(v), 'validation.positive')
      .refine(
        (v) => !minQuantity || compareDecimal(v, minQuantity) >= 0,
        'orders.errors.belowMinimum',
      )
      .refine(
        (v) => !maxQuantity || compareDecimal(v, maxQuantity) <= 0,
        'orders.errors.aboveStock',
      ),
    proposed_price: z
      .string()
      .trim()
      .refine((v) => !priceRequired || v !== '', 'validation.required')
      .refine((v) => v === '' || PRICE.test(v), 'validation.number')
      .refine((v) => v === '' || !isZero(v), 'validation.positive'),
    address_id: z.string().min(1, 'validation.required'),
    requested_delivery_date: z
      .string()
      .min(1, 'validation.required')
      .regex(DATE, 'validation.date')
      .refine((v) => !DATE.test(v) || v >= today, 'orders.errors.datePast')
      .refine(
        (v) => !DATE.test(v) || !terms.availability_date || v >= terms.availability_date,
        'orders.errors.dateBeforeHarvest',
      ),
    note: z
      .string()
      .trim()
      .max(NOTE_MAX, 'validation.tooLong')
      .refine(noControlExceptLines, 'validation.badCharacters'),
  });
}

export const emptyOrderForm = {
  quantity: '',
  proposed_price: '',
  address_id: '',
  requested_delivery_date: '',
  note: '',
};
export const ORDER_FORM_FIELDS = Object.keys(emptyOrderForm);

/**
 * Body of POST /orders. A chat order names its conversation, an offer order its offer (the server refuses both
 * together). An empty price is left out: the server then uses the listing's asking price.
 */
export function toOrderBody(values, { listingId, conversationId, offerId }) {
  const body = {
    listing_id: listingId,
    quantity: values.quantity.trim(),
    address_id: values.address_id,
    requested_delivery_date: values.requested_delivery_date,
  };
  if (values.proposed_price.trim()) body.proposed_price = values.proposed_price.trim();
  if (values.note.trim()) body.note = values.note.trim();
  if (offerId) body.offer_id = offerId;
  else if (conversationId) body.conversation_id = conversationId;
  return body;
}

/** True when the text is a valid quantity or price, so a summary can show it instead of a half-typed value. */
export const isQuantityText = (v) => QUANTITY.test(String(v ?? '').trim());
export const isPriceText = (v) => PRICE.test(String(v ?? '').trim());

/** Empty form for the farmer's change proposal: quantity, price and date are each optional, the policy tick is not. */
export const emptyProposeForm = {
  quantity: '',
  unit_price: '',
  delivery_date: '',
  policiesRead: false,
};
export const PROPOSE_FORM_FIELDS = ['quantity', 'unit_price', 'delivery_date'];

/**
 * The farmer's change proposal (POST /orders/:id/propose-changes). `order` gives the current terms: a value equal to
 * the current one is not a change, and at least one real change is needed. `today` is today in Dhaka. The server
 * checks the rest (stock, harvest date) and its messages are shown. Messages are i18n keys; the "nothing to propose"
 * messages sit on the `form` field.
 */
export function proposeChangesSchema(order = {}, today = dhakaToday()) {
  return z
    .object({
      quantity: z
        .string()
        .trim()
        .refine((v) => v === '' || QUANTITY.test(v), 'validation.number')
        .refine((v) => v === '' || !isZero(v), 'validation.positive'),
      unit_price: z
        .string()
        .trim()
        .refine((v) => v === '' || PRICE.test(v), 'validation.number')
        .refine((v) => v === '' || !isZero(v), 'validation.positive'),
      delivery_date: z
        .string()
        .refine((v) => v === '' || DATE.test(v), 'validation.date')
        .refine((v) => !DATE.test(v) || v >= today, 'orders.errors.datePast'),
      policiesRead: z.boolean().refine((v) => v === true, 'orders.propose.errors.policiesRequired'),
    })
    .superRefine((values, ctx) => {
      const { quantity, unit_price: price, delivery_date: date } = values;
      if (quantity === '' && price === '' && date === '') {
        ctx.addIssue({ code: 'custom', path: ['form'], message: 'orders.propose.errors.nothing' });
        return;
      }
      // A value that is not valid is already flagged on its own field; compare only when all typed ones are valid.
      const valid =
        (quantity === '' || QUANTITY.test(quantity)) &&
        (price === '' || PRICE.test(price)) &&
        (date === '' || DATE.test(date));
      if (!valid) return;
      const same =
        (quantity === '' || compareDecimal(quantity, order.quantity ?? '') === 0) &&
        (price === '' || compareDecimal(price, order.unit_price ?? '') === 0) &&
        (date === '' || date === order.requested_delivery_date);
      if (same) {
        ctx.addIssue({ code: 'custom', path: ['form'], message: 'orders.propose.errors.same' });
      }
    });
}

/** Body of POST /orders/:id/propose-changes: only the terms that were typed, as typed, plus the policy versions read. */
export function toProposeBody(values, policyVersions) {
  const body = { policy_versions: policyVersions };
  if (values.quantity.trim()) body.quantity = values.quantity.trim();
  if (values.unit_price.trim()) body.unit_price = values.unit_price.trim();
  if (values.delivery_date) body.delivery_date = values.delivery_date;
  return body;
}
