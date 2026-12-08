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
