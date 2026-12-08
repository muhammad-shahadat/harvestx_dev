import { describe, expect, it } from 'vitest';
import { emptyPayoutMethod, payoutMethodSchema, toPayoutMethodBody } from '@/features/payouts/schemas';

const wallet = { ...emptyPayoutMethod, provider: 'bKash', account_name: 'Karim', account_number: '01712 345-678' };
const bank = { ...wallet, kind: 'bank', provider: 'Sonali Bank', account_number: '1234567890', branch: 'Savar', routing_number: '123456789' };
const paths = (result) => result.error.issues.map((i) => i.path[0]);

describe('payoutMethodSchema', () => {
  it('accepts a wallet and drops spaces and hyphens from the number', () => {
    const result = payoutMethodSchema.safeParse(wallet);
    expect(result.success).toBe(true);
    expect(result.data.account_number).toBe('01712345678');
  });

  it('accepts a bank account with its routing number', () => {
    expect(payoutMethodSchema.safeParse(bank).success).toBe(true);
  });

  it('needs provider, holder name and a number of 8 to 20 digits', () => {
    const result = payoutMethodSchema.safeParse(emptyPayoutMethod);
    expect(paths(result)).toEqual(expect.arrayContaining(['provider', 'account_name', 'account_number']));
    expect(payoutMethodSchema.safeParse({ ...wallet, account_number: '1234567' }).success).toBe(false);
    expect(payoutMethodSchema.safeParse({ ...wallet, account_number: '1'.repeat(21) }).success).toBe(false);
    expect(payoutMethodSchema.safeParse({ ...wallet, account_number: '0171234567a' }).success).toBe(false);
  });

  it('needs a 9-digit routing number for a bank only', () => {
    expect(paths(payoutMethodSchema.safeParse({ ...bank, routing_number: '' }))).toEqual(['routing_number']);
    expect(payoutMethodSchema.safeParse({ ...bank, routing_number: '12345' }).success).toBe(false);
    expect(payoutMethodSchema.safeParse(wallet).success).toBe(true);
  });
});

describe('toPayoutMethodBody', () => {
  it('sends no branch or routing number for a wallet', () => {
    expect(toPayoutMethodBody({ ...wallet, account_number: '01712345678', branch: 'x', routing_number: '123456789' })).toEqual({
      kind: 'mfs',
      provider: 'bKash',
      account_name: 'Karim',
      account_number: '01712345678',
    });
  });

  it('sends the routing number and the branch when there is one', () => {
    expect(toPayoutMethodBody(bank)).toMatchObject({ kind: 'bank', branch: 'Savar', routing_number: '123456789' });
    expect(toPayoutMethodBody({ ...bank, branch: '' })).not.toHaveProperty('branch');
  });
});
