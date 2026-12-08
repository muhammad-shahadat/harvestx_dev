import { z } from 'zod';

// Quantities are text with at most 3 decimals (the server checks the same). "0", "0.0" and "0.000" are zero.
const AMOUNT = /^\d{1,12}(\.\d{1,3})?$/;

export const stockAdjustSchema = z.object({
  direction: z.enum(['add', 'remove']),
  amount: z
    .string()
    .trim()
    .min(1, 'validation.required')
    .regex(AMOUNT, 'validation.number')
    .refine((v) => !/^0+(\.0+)?$/.test(v), 'validation.positive'),
  reason: z.string().trim().min(1, 'validation.required').max(200, { message: 'validation.maxLength' }),
});

export const emptyStockAdjust = { direction: 'add', amount: '', reason: '' };

/** The body the server takes: a signed string, "-" in front for a removal. */
export function toStockBody(values) {
  const amount = values.amount.trim();
  return { delta: values.direction === 'remove' ? `-${amount}` : amount, reason: values.reason.trim() };
}

// ---- Create wizard. Rules mirror backend/src/validators/listingValidator.js. ----
export const PACKAGING_TYPES = ['sack', 'crate', 'bag', 'carton', 'bundle', 'loose', 'other'];
export const GRADES = ['A', 'B', 'C'];
const MAX_PACKAGING = 10;
// The server accepts no leading zeros ("05") and counts decimals.
const QUANTITY = /^(0|[1-9]\d{0,10})(\.\d{1,3})?$/;
const PRICE = /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/;
const isZero = (v) => /^0+(\.0+)?$/.test(v);
const noControlChars = (value) => !/\p{Cc}/u.test(value);
// Description keeps its line breaks.
const noControlExceptLines = (value) => !/[^\P{Cc}\n\r\t]/u.test(value);

const optionalText = (max) =>
  z.string().trim().max(max, 'validation.tooLong').refine(noControlChars, 'validation.badCharacters');

/** Step 1: crop, variety, description. */
export const contentStepSchema = z.object({
  crop_id: z.string().min(1, 'validation.required'),
  variety: optionalText(100),
  description: z
    .string()
    .trim()
    .max(2000, 'validation.tooLong')
    .refine(noControlExceptLines, 'validation.badCharacters'),
});

const packagingRow = z.object({
  packaging_type: z.enum(PACKAGING_TYPES, { error: 'validation.required' }),
  weight_kg: z
    .string()
    .trim()
    .min(1, 'validation.required')
    .regex(QUANTITY, 'validation.number')
    .refine((v) => !isZero(v), 'validation.positive'),
});

/** Step 2: quantity, price, place, packaging. An empty price means "price negotiable" (the server takes null). */
export const detailsStepSchema = z.object({
  unit_id: z.string().min(1, 'validation.required'),
  available_quantity: z.string().trim().min(1, 'validation.required').regex(QUANTITY, 'validation.number'),
  min_purchase_quantity: z
    .string()
    .trim()
    .min(1, 'validation.required')
    .regex(QUANTITY, 'validation.number')
    .refine((v) => !isZero(v), 'validation.positive'),
  asking_price: z
    .string()
    .trim()
    .refine((v) => v === '' || PRICE.test(v), 'validation.number')
    .refine((v) => v === '' || !isZero(v), 'validation.positive'),
  farmer_grade: z.enum(['', ...GRADES]),
  availability_date: z
    .string()
    .min(1, 'validation.required')
    .regex(/^20\d{2}-\d{2}-\d{2}$/, 'validation.date'),
  district_id: z.string().min(1, 'validation.required'),
  upazila_id: z.string().min(1, 'validation.required'),
  pickup_area: optionalText(200),
  packaging: z.array(packagingRow).max(MAX_PACKAGING, 'validation.tooMany'),
});

export const createListingSchema = contentStepSchema.extend(detailsStepSchema.shape);
export const CONTENT_STEP_FIELDS = ['crop_id', 'variety', 'description'];
export const DETAILS_STEP_FIELDS = Object.keys(detailsStepSchema.shape);

export const emptyListingForm = {
  crop_id: '',
  variety: '',
  description: '',
  unit_id: '',
  available_quantity: '',
  min_purchase_quantity: '',
  asking_price: '',
  farmer_grade: '',
  availability_date: '',
  district_id: '',
  upazila_id: '',
  pickup_area: '',
  packaging: [],
};

const orNull = (v) => (v.trim() === '' ? null : v.trim());
const packagingBody = (rows) => rows.map((r) => ({ packaging_type: r.packaging_type, weight_kg: r.weight_kg.trim() }));

/** Body of POST /listings. Text left empty is left out; an empty price is null (negotiable). */
export function toCreateBody(v) {
  const body = {
    crop_id: Number(v.crop_id),
    unit_id: Number(v.unit_id),
    district_id: Number(v.district_id),
    upazila_id: Number(v.upazila_id),
    available_quantity: v.available_quantity.trim(),
    min_purchase_quantity: v.min_purchase_quantity.trim(),
    availability_date: v.availability_date,
    asking_price: orNull(v.asking_price),
  };
  if (v.farmer_grade) body.farmer_grade = v.farmer_grade;
  for (const field of ['variety', 'description', 'pickup_area']) {
    if (v[field].trim()) body[field] = v[field].trim();
  }
  if (v.packaging.length > 0) body.packaging = packagingBody(v.packaging);
  return body;
}

/** PATCH /listings/:id/content, step 1 part: an empty text clears the field. */
export const toContentStepBody = (v) => ({
  crop_id: Number(v.crop_id),
  variety: orNull(v.variety),
  description: orNull(v.description),
});

/** PATCH /listings/:id/content, step 2 part (these are revision fields, so they live on the content endpoint). */
export const toPlaceBody = (v) => ({
  district_id: Number(v.district_id),
  upazila_id: Number(v.upazila_id),
  pickup_area: orNull(v.pickup_area),
  packaging: packagingBody(v.packaging),
});

/** PATCH /listings/:id, the operational fields. */
export const toOperationalBody = (v) => ({
  unit_id: Number(v.unit_id),
  available_quantity: v.available_quantity.trim(),
  min_purchase_quantity: v.min_purchase_quantity.trim(),
  availability_date: v.availability_date,
  asking_price: orNull(v.asking_price),
  farmer_grade: v.farmer_grade || null,
});

// ---- Edit page. The unit is left out: it cannot change once a version was submitted. ----
export const editListingSchema = createListingSchema.omit({ unit_id: true });
export const OPERATIONAL_EDIT_FIELDS = ['available_quantity', 'min_purchase_quantity', 'asking_price', 'farmer_grade', 'availability_date'];
export const REVIEW_EDIT_FIELDS = ['crop_id', 'variety', 'description', 'district_id', 'upazila_id', 'pickup_area', 'packaging'];

/** Form values from the listing detail: the newest version for the reviewed fields, the listing itself for the rest. */
export function toEditForm(listing) {
  const revision = listing.latest_revision ?? listing.live_revision;
  return {
    crop_id: String(revision.crop_id),
    variety: revision.variety ?? '',
    description: revision.description ?? '',
    available_quantity: listing.available_quantity,
    min_purchase_quantity: listing.min_purchase_quantity,
    asking_price: listing.asking_price ?? '',
    farmer_grade: listing.farmer_grade ?? '',
    availability_date: String(listing.availability_date).slice(0, 10),
    district_id: String(revision.district_id),
    upazila_id: String(revision.upazila_id),
    pickup_area: revision.pickup_area ?? '',
    packaging: revision.packaging.map((p) => ({ packaging_type: p.packaging_type, weight_kg: p.weight_kg })),
  };
}

const sameText = (a, b) => String(a ?? '').trim() === String(b ?? '').trim();

/**
 * The two bodies of the edit page, holding only what changed. `operational` goes to PATCH /listings/:id (applies now),
 * `content` to PATCH /listings/:id/content (needs review). A body is null when nothing in it changed.
 * Moving the district sends the sub-district with it, because the server checks that they belong together.
 */
export function toEditBodies(initial, current) {
  const operational = {};
  const all = toOperationalBody({ ...current, unit_id: '0' });
  delete all.unit_id;
  for (const field of OPERATIONAL_EDIT_FIELDS) {
    if (!sameText(initial[field], current[field])) operational[field] = all[field];
  }

  const content = {};
  if (!sameText(initial.crop_id, current.crop_id)) content.crop_id = Number(current.crop_id);
  if (!sameText(initial.variety, current.variety)) content.variety = orNull(current.variety);
  if (!sameText(initial.description, current.description)) content.description = orNull(current.description);
  if (!sameText(initial.district_id, current.district_id) || !sameText(initial.upazila_id, current.upazila_id)) {
    content.district_id = Number(current.district_id);
    content.upazila_id = Number(current.upazila_id);
  }
  if (!sameText(initial.pickup_area, current.pickup_area)) content.pickup_area = orNull(current.pickup_area);
  if (JSON.stringify(packagingBody(initial.packaging)) !== JSON.stringify(packagingBody(current.packaging))) {
    content.packaging = packagingBody(current.packaging);
  }

  return {
    operational: Object.keys(operational).length > 0 ? operational : null,
    content: Object.keys(content).length > 0 ? content : null,
  };
}
