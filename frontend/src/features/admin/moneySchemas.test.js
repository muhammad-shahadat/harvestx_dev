import { describe, expect, it } from 'vitest';
import {
  adminCancelSchema,
  approveCancellationSchema,
  createRefundSchema,
  partyRestricted,
  resolveComplaintSchema,
  toAdminCancelBody,
  toResolveComplaintBody,
} from '@/features/admin/moneySchemas';

const issues = (schema, value) => {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join('.')}:${i.message}`);
};

describe('resolve complaint', () => {
  const base = { outcome: 'rejected', amount: '', affects_product_value: true, reason: 'Photos show fresh produce' };

  it('needs no amount for a rejection or a full refund', () => {
    expect(issues(resolveComplaintSchema, base)).toEqual([]);
    expect(issues(resolveComplaintSchema, { ...base, outcome: 'full_refund' })).toEqual([]);
  });

  it('needs a valid, positive amount for an adjustment or a partial refund', () => {
    expect(issues(resolveComplaintSchema, { ...base, outcome: 'adjustment' })).toContain('amount:validation.required');
    expect(issues(resolveComplaintSchema, { ...base, outcome: 'partial_refund', amount: '12.345' })).toContain('amount:validation.number');
    expect(issues(resolveComplaintSchema, { ...base, outcome: 'partial_refund', amount: '0.00' })).toContain('amount:validation.positive');
    expect(issues(resolveComplaintSchema, { ...base, outcome: 'partial_refund', amount: '150.50' })).toEqual([]);
  });

  it('needs a reason', () => {
    expect(issues(resolveComplaintSchema, { ...base, reason: '  ' })).toContain('reason:validation.required');
  });

  it('sends only what the server accepts for each outcome', () => {
    const typed = { outcome: 'rejected', amount: '99', affects_product_value: false, reason: ' no ' };
    expect(toResolveComplaintBody(typed)).toEqual({ outcome: 'rejected', reason: 'no' });
    expect(toResolveComplaintBody({ ...typed, outcome: 'adjustment' })).toEqual({ outcome: 'adjustment', reason: 'no', amount: '99' });
    expect(toResolveComplaintBody({ ...typed, outcome: 'partial_refund' })).toEqual({
      outcome: 'partial_refund',
      reason: 'no',
      amount: '99',
      affects_product_value: false,
    });
  });
});

describe('money forms', () => {
  it('accepts 0 for a cancellation without a refund, refuses a third decimal', () => {
    const ok = { refund_amount: '0', affects_product_value: true, note: 'ok' };
    expect(issues(approveCancellationSchema, ok)).toEqual([]);
    expect(issues(approveCancellationSchema, { ...ok, refund_amount: '1.234' })).toContain('refund_amount:validation.number');
    expect(issues(approveCancellationSchema, { ...ok, note: '' })).toContain('note:validation.required');
  });

  it('a new refund must be above zero', () => {
    const ok = { payment_id: 'p1', amount: '10', category: 'other', affects_product_value: true, reason: 'x' };
    expect(issues(createRefundSchema, ok)).toEqual([]);
    expect(issues(createRefundSchema, { ...ok, amount: '0' })).toContain('amount:validation.positive');
    expect(issues(createRefundSchema, { ...ok, category: 'complaint' })).toContain('category:validation.required');
  });

  it('cancelling an order: the refund amount goes only with a paid order', () => {
    const typed = { reason: ' banned ', refund_amount: '200.00', affects_product_value: false };
    expect(issues(adminCancelSchema, typed)).toEqual([]);
    expect(toAdminCancelBody(typed, false)).toEqual({ reason: 'banned' });
    expect(toAdminCancelBody(typed, true)).toEqual({ reason: 'banned', refund_amount: '200.00', affects_product_value: false });
  });

  it('finds an order whose buyer or farmer is restricted', () => {
    expect(partyRestricted({ buyer: { account_status: 'active' }, farmer: { account_status: 'banned' } })).toBe(true);
    expect(partyRestricted({ buyer: { account_status: 'active' }, farmer: { account_status: 'active' } })).toBe(false);
  });
});
