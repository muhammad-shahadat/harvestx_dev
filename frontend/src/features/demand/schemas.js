import { z } from 'zod';
import { dhakaToday } from '@/lib/format';

// Same shapes the server takes (backend/src/validators/demandRequestValidator.js and demandOfferValidator.js):
// text, no leading zeros, 3 decimals for a quantity and 2 for a price. The server stays the authority.
const QUANTITY = /^(0|[1-9]\d{0,10})(\.\d{1,3})?$/;
const PRICE = /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/;
const DATE = /^20\d{2}-\d{2}-\d{2}$/;
export const NOTE_MAX = 1000;

const isZero = (v) => /^0+(\.0+)?$/.test(v);
const noControlExceptLines = (value) => !/[^\P{Cc}\n\r\t]/u.test(value);

const quantity = z
  .string()
  .trim()
  .min(1, 'validation.required')
  .regex(QUANTITY, 'validation.number')
  .refine((v) => !isZero(v), 'validation.positive');

const price = z
  .string()
  .trim()
  .min(1, 'validation.required')
  .regex(PRICE, 'validation.number')
  .refine((v) => !isZero(v), 'validation.positive');

const optionalPrice = z
  .string()
  .trim()
  .refine((v) => v === '' || PRICE.test(v), 'validation.number')
  .refine((v) => v === '' || !isZero(v), 'validation.positive');

const note = z
  .string()
  .trim()
  .max(NOTE_MAX, 'validation.tooLong')
  .refine(noControlExceptLines, 'validation.badCharacters');

const futureDate = (today, key) =>
  z
    .string()
    .min(1, 'validation.required')
    .regex(DATE, 'validation.date')
    .refine((v) => !DATE.test(v) || v >= today, key);

/** The buyer's demand request. `today` is today in Dhaka; the required-by date cannot be before it. */
export function demandRequestSchema(today = dhakaToday()) {
  return z.object({
    crop_id: z.string().min(1, 'validation.required'),
    quantity,
    unit_id: z.string().min(1, 'validation.required'),
    max_price_per_unit: optionalPrice,
    district_id: z.string().min(1, 'validation.required'),
    upazila_id: z.string().min(1, 'validation.required'),
    required_by: futureDate(today, 'demand.errors.datePast'),
    notes: note,
  });
}

export const emptyDemandRequest = {
  crop_id: '',
  quantity: '',
  unit_id: '',
  max_price_per_unit: '',
  district_id: '',
  upazila_id: '',
  required_by: '',
  notes: '',
};
export const DEMAND_REQUEST_FIELDS = Object.keys(emptyDemandRequest);

/** Body of POST /demand-requests. Ids are numbers on the wire; an empty price or note is left out. */
export function toDemandRequestBody(values) {
  const body = {
    crop_id: Number(values.crop_id),
    quantity: values.quantity.trim(),
    unit_id: Number(values.unit_id),
    district_id: Number(values.district_id),
    upazila_id: Number(values.upazila_id),
    required_by: values.required_by,
  };
  if (values.max_price_per_unit.trim()) body.max_price_per_unit = values.max_price_per_unit.trim();
  if (values.notes.trim()) body.notes = values.notes.trim();
  return body;
}

/** The farmer's offer. `listing_id` is '' for none. */
export function offerSchema(today = dhakaToday()) {
  return z.object({
    price_per_unit: price,
    quantity,
    unit_id: z.string().min(1, 'validation.required'),
    available_on: futureDate(today, 'demand.errors.availablePast'),
    listing_id: z.string(),
    note,
  });
}

export const emptyOffer = { price_per_unit: '', quantity: '', unit_id: '', available_on: '', listing_id: '', note: '' };
export const OFFER_FIELDS = Object.keys(emptyOffer);

/** Body of POST /demand-requests/:id/offers. */
export function toOfferBody(values) {
  const body = {
    quantity: values.quantity.trim(),
    unit_id: Number(values.unit_id),
    price_per_unit: values.price_per_unit.trim(),
    available_on: values.available_on,
  };
  if (values.listing_id) body.listing_id = values.listing_id;
  if (values.note.trim()) body.note = values.note.trim();
  return body;
}

/** Body of PATCH /demand-offers/:id: every field, so a cleared note or listing is cleared (null) on the server. */
export function toOfferEditBody(values) {
  return {
    quantity: values.quantity.trim(),
    unit_id: Number(values.unit_id),
    price_per_unit: values.price_per_unit.trim(),
    available_on: values.available_on,
    listing_id: values.listing_id || null,
    note: values.note.trim() || null,
  };
}
