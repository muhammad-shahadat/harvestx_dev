import { z } from 'zod';
import { dhakaToday } from '@/lib/format';
import { MONEY_TEXT } from '@/features/admin/moneySchemas';

// Messages are i18n keys. Rules mirror backend/src/validators/payoutValidator.js and reconciliationValidator.js.
export const PAYOUT_REASON_MAX = 500;
export const PAYOUT_REFERENCE_MAX = 100;
export const RECONCILIATION_TEXT_MAX = 1000;
export const PROVIDER_REF_MAX = 200;

export const PAYOUT_STATUSES = ['pending', 'processing', 'paid', 'failed', 'reversed'];
export const PAYOUT_METHOD_STATUSES = ['pending_verification', 'verified', 'rejected'];
export const SETTLEMENT_VIEWS = ['eligible', 'held', 'due'];
export const RECORD_TYPES = ['payment', 'refund', 'payout'];
export const ITEM_STATUSES = ['open', 'resolved'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const reason = () => z.string().trim().min(1, 'validation.required').max(PAYOUT_REASON_MAX, 'validation.tooLong');
const note = () => z.string().trim().min(1, 'validation.required').max(RECONCILIATION_TEXT_MAX, 'validation.tooLong');
const isZero = (v) => /^0+(\.0+)?$/.test(v);

/** Which buttons a payout shows, by its status. `retry` is a new payout that replaces a failed or reversed one. */
export function payoutActions(status) {
  switch (status) {
    case 'pending':
      return ['start', 'fail'];
    case 'processing':
      return ['paid', 'fail'];
    case 'paid':
      return ['reverse'];
    case 'failed':
    case 'reversed':
      return ['retry'];
    default:
      return [];
  }
}

/** Create a payout: the amount (money text, more than zero); a retry also needs the reason. */
export function createPayoutSchema(isRetry) {
  return z.object({
    amount: z
      .string()
      .trim()
      .min(1, 'validation.required')
      .regex(MONEY_TEXT, 'validation.number')
      .refine((v) => !MONEY_TEXT.test(v) || !isZero(v), 'validation.positive'),
    reason: isRetry ? reason() : z.string().trim().max(PAYOUT_REASON_MAX, 'validation.tooLong'),
  });
}
export const CREATE_PAYOUT_FIELDS = ['amount', 'reason', 'retry_of_id', 'settlement_id'];

export function toCreatePayoutBody(values, { settlementId, retryOfId }) {
  const body = { settlement_id: settlementId, amount: values.amount.trim() };
  if (retryOfId) {
    body.retry_of_id = retryOfId;
    body.reason = values.reason.trim();
  }
  return body;
}

/** Mark paid: the bank or wallet reference and the day it was sent (Dhaka today at the latest). */
export const markPaidSchema = z.object({
  reference: z.string().trim().min(1, 'validation.required').max(PAYOUT_REFERENCE_MAX, 'validation.tooLong'),
  paid_on: z
    .string()
    .trim()
    .regex(DAY, 'validation.date')
    .refine((v) => !DAY.test(v) || v <= dhakaToday(), 'adminPayouts.errors.futureDate'),
});
export const emptyMarkPaid = { reference: '', paid_on: '' };
export const MARK_PAID_FIELDS = ['reference', 'paid_on'];

/** A reason only (reject a method, mark failed, reverse, reveal a number). */
export const payoutReasonSchema = z.object({ reason: reason() });

/** Record a difference between our record and the provider's. */
export const createReconciliationSchema = z.object({
  record_type: z.enum(RECORD_TYPES, { message: 'validation.required' }),
  record_id: z.string().trim().regex(UUID, 'adminPayouts.errors.badId'),
  provider_ref: z.string().trim().max(PROVIDER_REF_MAX, 'validation.tooLong'),
  provider_amount: z
    .string()
    .trim()
    .refine((v) => v === '' || MONEY_TEXT.test(v), 'validation.number'),
  discrepancy: note(),
});
export const emptyReconciliation = { record_type: 'payment', record_id: '', provider_ref: '', provider_amount: '', discrepancy: '' };
export const CREATE_RECONCILIATION_FIELDS = ['record_type', 'record_id', 'provider_ref', 'provider_amount', 'discrepancy'];

export function toReconciliationBody(values) {
  const body = { record_type: values.record_type, record_id: values.record_id.trim(), discrepancy: values.discrepancy.trim() };
  if (values.provider_ref.trim()) body.provider_ref = values.provider_ref.trim();
  if (values.provider_amount.trim()) body.provider_amount = values.provider_amount.trim();
  return body;
}

export const resolveReconciliationSchema = z.object({ resolution_note: note() });
