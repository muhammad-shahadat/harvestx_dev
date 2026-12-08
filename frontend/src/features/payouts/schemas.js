import { z } from 'zod';

// Messages are i18n keys. Rules mirror backend/src/config/payouts.js and validators/payoutValidator.js.
export const PAYOUT_METHOD_KINDS = ['mfs', 'bank'];
const ACCOUNT_NUMBER = /^\d{8,20}$/;
const ROUTING_NUMBER = /^\d{9}$/;

const noControlChars = (value) => !/\p{Cc}/u.test(value);
const text = (max) =>
  z.string().trim().max(max, 'validation.tooLong').refine(noControlChars, 'validation.badCharacters');
const requiredText = (max) => text(max).min(1, 'validation.required');

/** Spaces and hyphens are how people write numbers; the server keeps only the digits. */
export const digitsOnly = (value) => String(value ?? '').replace(/[\s-]/g, '');

export const payoutMethodSchema = z
  .object({
    kind: z.enum(PAYOUT_METHOD_KINDS),
    provider: requiredText(100),
    account_name: requiredText(100),
    account_number: z
      .string()
      .transform(digitsOnly)
      .pipe(z.string().regex(ACCOUNT_NUMBER, 'payouts.method.accountNumberRule')),
    branch: text(100),
    routing_number: z.string().trim(),
  })
  .superRefine((value, ctx) => {
    if (value.kind === 'bank' && !ROUTING_NUMBER.test(value.routing_number)) {
      ctx.addIssue({ code: 'custom', path: ['routing_number'], message: 'payouts.method.routingRule' });
    }
  });

export const emptyPayoutMethod = {
  kind: 'mfs',
  provider: '',
  account_name: '',
  account_number: '',
  branch: '',
  routing_number: '',
};

/** Request body from validated values: branch and routing number are for bank accounts only. */
export function toPayoutMethodBody(values) {
  const body = {
    kind: values.kind,
    provider: values.provider,
    account_name: values.account_name,
    account_number: values.account_number,
  };
  if (values.kind === 'bank') {
    if (values.branch) body.branch = values.branch;
    body.routing_number = values.routing_number;
  }
  return body;
}
