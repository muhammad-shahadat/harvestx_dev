import { z } from 'zod';

// Messages are i18n keys. Rules mirror backend/src/validators/userValidator.js and commonFields.js.
export const MOBILE_NUMBER = /^(\+?88)?01[3-9]\d{8}$/;
export const ADDRESS_PURPOSES = ['both', 'delivery', 'pickup'];

const noControlChars = (value) => !/\p{Cc}/u.test(value);
const requiredText = (max) =>
  z
    .string()
    .trim()
    .min(1, 'validation.required')
    .max(max, 'validation.tooLong')
    .refine(noControlChars, 'validation.badCharacters');
const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max, 'validation.tooLong')
    .refine(noControlChars, 'validation.badCharacters');

export const profileSchema = z.object({
  full_name: requiredText(100),
  // Empty removes the number (the server takes null).
  mobile_number: z.string().trim().refine((v) => v === '' || MOBILE_NUMBER.test(v), 'validation.mobile'),
  preferred_language: z.enum(['bn', 'en']),
});

export const addressSchema = z.object({
  label: optionalText(50),
  district_id: z.string().min(1, 'validation.required'),
  upazila_id: z.string().min(1, 'validation.required'),
  address_line: requiredText(300),
  landmark: optionalText(200),
  purpose: z.enum(ADDRESS_PURPOSES),
  is_default: z.boolean(),
});

export const emptyAddress = {
  label: '',
  district_id: '',
  upazila_id: '',
  address_line: '',
  landmark: '',
  purpose: 'both',
  is_default: false,
};

/** Form values -> POST body. Empty label and landmark are sent as null so an edit can clear them. */
export function toAddressBody(values) {
  return {
    label: values.label || null,
    district_id: Number(values.district_id),
    upazila_id: Number(values.upazila_id),
    address_line: values.address_line,
    landmark: values.landmark || null,
    purpose: values.purpose,
    is_default: values.is_default,
  };
}

/** Saved address -> form values. */
export function fromAddress(address) {
  return {
    label: address.label ?? '',
    district_id: String(address.district_id),
    upazila_id: String(address.upazila_id),
    address_line: address.address_line,
    landmark: address.landmark ?? '',
    purpose: address.purpose,
    is_default: address.is_default,
  };
}

export const toProfileBody = (values) => ({
  full_name: values.full_name,
  mobile_number: values.mobile_number === '' ? null : values.mobile_number,
  preferred_language: values.preferred_language,
});
