import { z } from 'zod';

// Messages are i18n keys. Rules mirror backend/src/validators/refundValidator.js, orderValidator.js and
// complaintValidator.js: money is text with at most 2 decimals; reasons are required text of at most 500 characters.
export const MONEY_TEXT = /^\d{1,12}(\.\d{1,2})?$/;
const isZero = (v) => /^0+(\.0+)?$/.test(v);
export const MONEY_REASON_MAX = 500;

const reason = () => z.string().trim().min(1, 'validation.required').max(MONEY_REASON_MAX, 'validation.tooLong');
const money = () => z.string().trim().min(1, 'validation.required').regex(MONEY_TEXT, 'validation.number');
const positiveMoney = () => money().refine((v) => !MONEY_TEXT.test(v) || !isZero(v), 'validation.positive');

export const DIRECT_REFUND_CATEGORIES = ['shortage', 'late_payment', 'other'];
export const REFUND_CATEGORIES = ['cancellation', 'shortage', 'complaint', 'late_payment', 'other'];
export const REFUND_STATUSES = ['requested', 'approved', 'processed', 'failed'];
export const CANCELLATION_STATUSES = ['pending', 'approved', 'rejected'];
export const LATE_RESOLUTIONS = ['refund_required', 'reinstated', 'refunded'];
export const COMPLAINT_OUTCOMES = ['rejected', 'adjustment', 'partial_refund', 'full_refund'];
export const OUTCOMES_WITH_AMOUNT = ['adjustment', 'partial_refund'];

/** The only "reason"-style text: used by reinstate, reject cancellation and the like. */
export const reasonSchema = z.object({ reason: reason() });

/** Approve a cancellation request: "0" is allowed (cancel with no refund). */
export const approveCancellationSchema = z.object({
  refund_amount: money(),
  affects_product_value: z.boolean(),
  note: reason(),
});
export const emptyApproveCancellation = { refund_amount: '', affects_product_value: true, note: '' };
export const APPROVE_CANCELLATION_FIELDS = ['refund_amount', 'affects_product_value', 'note'];

export const toApproveCancellationBody = (values) => ({
  refund_amount: values.refund_amount.trim(),
  affects_product_value: values.affects_product_value,
  note: values.note.trim(),
});

/** Create a refund against one payment. */
export const createRefundSchema = z.object({
  payment_id: z.string().trim().min(1, 'validation.required'),
  amount: positiveMoney(),
  category: z.enum(DIRECT_REFUND_CATEGORIES, { message: 'validation.required' }),
  affects_product_value: z.boolean(),
  reason: reason(),
});
export const emptyCreateRefund = { payment_id: '', amount: '', category: 'other', affects_product_value: true, reason: '' };
export const CREATE_REFUND_FIELDS = ['payment_id', 'amount', 'category', 'affects_product_value', 'reason'];

export const toCreateRefundBody = (values) => ({
  payment_id: values.payment_id.trim(),
  amount: values.amount.trim(),
  category: values.category,
  affects_product_value: values.affects_product_value,
  reason: values.reason.trim(),
});

/** Cancel an order of a suspended or banned user. The refund amount only applies to an order that is already paid. */
export const adminCancelSchema = z.object({
  reason: reason(),
  refund_amount: z
    .string()
    .trim()
    .refine((v) => v === '' || MONEY_TEXT.test(v), 'validation.number'),
  affects_product_value: z.boolean(),
});
export const emptyAdminCancel = { reason: '', refund_amount: '', affects_product_value: true };
export const ADMIN_CANCEL_FIELDS = ['reason', 'refund_amount', 'affects_product_value'];

export function toAdminCancelBody(values, paid) {
  const body = { reason: values.reason.trim() };
  const amount = values.refund_amount.trim();
  if (paid && amount) {
    body.refund_amount = amount;
    body.affects_product_value = values.affects_product_value;
  }
  return body;
}

/**
 * Resolve a complaint. The amount is needed for `adjustment` and `partial_refund` and refused for the others; only a
 * partial refund takes `affects_product_value` (the server refuses it elsewhere), so the body leaves it out.
 */
export const resolveComplaintSchema = z
  .object({
    outcome: z.enum(COMPLAINT_OUTCOMES, { message: 'validation.required' }),
    amount: z.string().trim(),
    affects_product_value: z.boolean(),
    reason: reason(),
  })
  .superRefine((value, ctx) => {
    if (!OUTCOMES_WITH_AMOUNT.includes(value.outcome)) return;
    if (!value.amount) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'validation.required' });
    else if (!MONEY_TEXT.test(value.amount)) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'validation.number' });
    else if (isZero(value.amount)) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'validation.positive' });
  });
export const emptyResolveComplaint = { outcome: 'rejected', amount: '', affects_product_value: true, reason: '' };
export const RESOLVE_COMPLAINT_FIELDS = ['outcome', 'amount', 'affects_product_value', 'reason'];

export function toResolveComplaintBody(values) {
  const body = { outcome: values.outcome, reason: values.reason.trim() };
  if (OUTCOMES_WITH_AMOUNT.includes(values.outcome)) body.amount = values.amount.trim();
  if (values.outcome === 'partial_refund') body.affects_product_value = values.affects_product_value;
  return body;
}

/** Can the admin cancel this order here? Only for a restricted party; the server checks it too. */
export const partyRestricted = (order) =>
  ['suspended', 'banned'].some((s) => order.buyer?.account_status === s || order.farmer?.account_status === s);

export const ORDER_ENDED = ['cancelled', 'rejected', 'expired', 'completed'];
/** Is money held for this order (so a refund amount makes sense)? */
export const isPaidOrder = (order) => ['paid', 'partially_refunded'].includes(order.payment_status);
