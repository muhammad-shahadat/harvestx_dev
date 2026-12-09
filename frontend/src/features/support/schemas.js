import { z } from 'zod';

// Same limits as the server (backend/src/config/support.js). The server stays the authority.
export const SUPPORT_SUBJECT_MAX = 150;
export const SUPPORT_BODY_MAX = 2000;
export const MAX_SUPPORT_ATTACHMENTS = 5;

const noControlExceptLines = (value) => !/[^\P{Cc}\n\r\t]/u.test(value);

const body = () =>
  z
    .string()
    .trim()
    .min(1, 'validation.required')
    .max(SUPPORT_BODY_MAX, 'validation.tooLong')
    .refine(noControlExceptLines, 'validation.badCharacters');

/** The new request: a subject and a message. The links to an order or chat come from the URL, not from the form. */
export const supportRequestSchema = z.object({
  subject: z
    .string()
    .trim()
    .min(1, 'validation.required')
    .max(SUPPORT_SUBJECT_MAX, 'validation.tooLong')
    .refine((value) => !/\p{Cc}/u.test(value), 'validation.badCharacters'),
  body: body(),
});
export const emptySupportRequestForm = { subject: '', body: '' };
export const SUPPORT_REQUEST_FIELDS = ['subject', 'body', 'attachments'];

/** A reply on a request. */
export const supportReplySchema = z.object({ body: body() });
export const emptySupportReplyForm = { body: '' };
export const SUPPORT_REPLY_FIELDS = ['body', 'attachments'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A link id from the URL when it looks like an id, else null (a bad value is dropped, not sent). */
export const linkId = (value) => (typeof value === 'string' && UUID.test(value) ? value : null);

/** Multipart body of POST /support-requests. `links` is `{ orderId, conversationId }`. */
export function toSupportRequestFormData(values, files, links = {}) {
  const form = new FormData();
  form.append('subject', values.subject.trim());
  form.append('body', values.body.trim());
  if (links.orderId) form.append('order_id', links.orderId);
  if (links.conversationId) form.append('conversation_id', links.conversationId);
  for (const file of files) form.append('attachments', file);
  return form;
}

/** Multipart body of POST /support-requests/:id/messages. */
export function toSupportReplyFormData(values, files) {
  const form = new FormData();
  form.append('body', values.body.trim());
  for (const file of files) form.append('attachments', file);
  return form;
}
