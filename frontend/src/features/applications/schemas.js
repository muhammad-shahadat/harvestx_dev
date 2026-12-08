import { z } from 'zod';
import { MOBILE_NUMBER } from '@/features/account/schemas';

// Messages are i18n keys. Rules mirror backend/src/validators/applicationValidator.js.
export const BUSINESS_TYPES = ['wholesaler', 'retailer', 'restaurant', 'hotel', 'other'];
export const FARMER_DOCUMENTS = [
  { name: 'farmer_card_front', maxCount: 1, required: true },
  { name: 'farmer_card_back', maxCount: 1 },
];
export const BUYER_DOCUMENTS = [
  { name: 'trade_license', maxCount: 1 },
  { name: 'other', maxCount: 3 },
];

const BENGALI_ZERO = 0x09e6;

/** The server accepts Bengali digits, spaces and hyphens and stores one form: so do we. */
export const normalizeCardNumber = (value) =>
  String(value ?? '')
    .replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - BENGALI_ZERO))
    .replace(/[\s-]/g, '');

const noControlChars = (value) => !/\p{Cc}/u.test(value);
const text = (max) =>
  z.string().trim().min(1, 'validation.required').max(max, 'validation.tooLong').refine(noControlChars, 'validation.badCharacters');

const location = {
  district_id: z.string().min(1, 'validation.required'),
  upazila_id: z.string().min(1, 'validation.required'),
};

// The farmer form has four steps: details, location, card photos (checked by `checkFarmerPhotos`), review.
export const farmerDetailsSchema = z.object({
  full_name: text(100),
  farm_address: text(300),
  farmer_card_number: z
    .string()
    .min(1, 'validation.required')
    .refine((value) => /^[0-9]{6,20}$/.test(normalizeCardNumber(value)), 'applications.cardNumberInvalid'),
});
export const locationSchema = z.object(location);
export const farmerSchema = farmerDetailsSchema.extend(location);
export const FARMER_STEP_FIELDS = [
  ['full_name', 'farm_address', 'farmer_card_number'],
  ['district_id', 'upazila_id'],
];

export const buyerSchema = z.object({
  business_name: text(150),
  business_type: z.enum(BUSINESS_TYPES, { error: 'validation.required' }),
  contact_person: text(100),
  mobile: z.string().trim().regex(MOBILE_NUMBER, 'validation.mobile'),
  address_line: text(300),
  ...location,
});

/** Step 3 of the farmer form: the front of the card is required. Returns an i18n key or null. */
export const checkFarmerPhotos = ({ farmer_card_front: front = [] }) =>
  front.length === 0 ? 'applications.frontRequired' : null;

/** Multipart body: the fields as text, each file under its field name. `files`: [{ name, file }]. */
export function buildApplicationFormData(kind, values, files) {
  const formData = new FormData();
  for (const [key, value] of Object.entries(values)) {
    formData.append(key, key === 'farmer_card_number' ? normalizeCardNumber(value) : String(value).trim());
  }
  for (const { name, file } of files) formData.append(name, file);
  return formData;
}
