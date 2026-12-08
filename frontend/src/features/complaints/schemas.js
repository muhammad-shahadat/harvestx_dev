import { z } from 'zod';
import { COMPLAINT_TYPES } from '@/features/complaints/complaintRules';
import { compareDecimal, isQuantityText } from '@/features/orders/schemas';

// Same limits as the server (backend/src/config/complaints.js, complaintValidator.js). The server stays the authority.
export const COMPLAINT_TEXT_MAX = 2000;
export const MAX_COMPLAINT_PHOTOS = 5;

const noControlExceptLines = (value) => !/[^\P{Cc}\n\r\t]/u.test(value);

const text = () =>
  z
    .string()
    .trim()
    .min(1, 'validation.required')
    .max(COMPLAINT_TEXT_MAX, 'validation.tooLong')
    .refine(noControlExceptLines, 'validation.badCharacters');

/**
 * The form that reports a problem. `order` gives the ordered quantity: the affected quantity may not be above it. The
 * quantity stays text, exactly as typed. Messages are i18n keys.
 */
export function complaintSchema(order = {}) {
  return z.object({
    type: z.string().refine((value) => COMPLAINT_TYPES.includes(value), 'validation.required'),
    description: text(),
    affected_quantity: z
      .string()
      .trim()
      .min(1, 'validation.required')
      .refine(isQuantityText, 'validation.number')
      .refine((value) => !isQuantityText(value) || compareDecimal(value, '0') > 0, 'validation.positive')
      .refine(
        (value) =>
          !isQuantityText(value) || !order.quantity || compareDecimal(value, order.quantity) <= 0,
        'complaints.form.errors.quantityTooLarge',
      ),
  });
}

export const emptyComplaintForm = { type: '', description: '', affected_quantity: '' };

/** Server field names the complaint form shows errors on. */
export const COMPLAINT_FORM_FIELDS = ['type', 'description', 'affected_quantity', 'evidence'];

/** A reply on a complaint: text only (photos are picked beside it). */
export const responseSchema = z.object({ body: text() });
export const emptyResponseForm = { body: '' };
export const RESPONSE_FORM_FIELDS = ['body', 'evidence'];

/** Multipart body of POST /orders/:id/complaints from validated values and the picked photos (`File`s). */
export function toComplaintFormData(values, files) {
  const form = new FormData();
  form.append('type', values.type);
  form.append('description', values.description.trim());
  form.append('affected_quantity', values.affected_quantity.trim());
  for (const file of files) form.append('evidence', file);
  return form;
}

/** Multipart body of POST /complaints/:id/responses. */
export function toResponseFormData(values, files) {
  const form = new FormData();
  form.append('body', values.body.trim());
  for (const file of files) form.append('evidence', file);
  return form;
}
