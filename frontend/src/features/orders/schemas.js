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
