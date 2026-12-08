import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RESULT_VIEW,
  buyerPolicyVersions,
  clearPaymentSession,
  followRedirect,
  isFinalView,
  paymentSessionEntry,
  readPaymentSession,
  resultView,
  savePaymentSession,
} from '@/features/checkout/paymentFlow';

beforeEach(() => sessionStorage.clear());

describe('followRedirect', () => {
  const origin = 'http://localhost:5173';

  it('navigates by path when the address is on the same origin', () => {
    const navigate = vi.fn();
    const assign = vi.fn();
    followRedirect(`${origin}/payments/fake/HX-1?x=1#top`, { navigate, assign, origin });
    expect(navigate).toHaveBeenCalledWith('/payments/fake/HX-1?x=1#top');
    expect(assign).not.toHaveBeenCalled();
  });

  it('leaves the app with a full page load when the origin differs', () => {
    const navigate = vi.fn();
    const assign = vi.fn();
    followRedirect('https://pay.example.com/session/abc', { navigate, assign, origin });
    expect(assign).toHaveBeenCalledWith('https://pay.example.com/session/abc');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('treats an address it cannot read as another origin', () => {
    const navigate = vi.fn();
    const assign = vi.fn();
    followRedirect('http://', { navigate, assign, origin });
    expect(assign).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe('payment session entry', () => {
  it('is built from the payment and the checkout, with no secret', () => {
    const entry = paymentSessionEntry(
      { merchant_ref: 'HX-1-1', amount: '5900.00', currency: 'BDT', id: 'p1', status: 'initiated' },
      { order_id: 'o1', order_number: 'HX-1001', snapshot_version: 3 },
    );
    expect(entry).toEqual({
      merchant_ref: 'HX-1-1',
      amount: '5900.00',
      currency: 'BDT',
      order_id: 'o1',
      order_number: 'HX-1001',
    });
  });

  it('is saved under payment:<merchant_ref>, read back and cleared', () => {
    const entry = { merchant_ref: 'HX-1-1', amount: '10.00', currency: 'BDT', order_id: 'o1', order_number: 'N' };
    savePaymentSession(entry);
    expect(sessionStorage.getItem('payment:HX-1-1')).toBe(JSON.stringify(entry));
    expect(readPaymentSession('HX-1-1')).toEqual(entry);
    clearPaymentSession('HX-1-1');
    expect(readPaymentSession('HX-1-1')).toBeNull();
  });

  it('reads null for a missing or damaged entry', () => {
    expect(readPaymentSession('none')).toBeNull();
    sessionStorage.setItem('payment:bad', '{not json');
    expect(readPaymentSession('bad')).toBeNull();
  });
});

describe('buyerPolicyVersions', () => {
  it('sends the two buyer kinds only', () => {
    expect(
      buyerPolicyVersions({
        cancellation: { version: 3 },
        adjustment: { version: 2 },
        settlement: { version: 5 },
      }),
    ).toEqual({ cancellation: 3, adjustment: 2 });
  });

  it('is null when a kind has no text', () => {
    expect(buyerPolicyVersions({ cancellation: { version: 3 }, adjustment: null })).toBeNull();
    expect(buyerPolicyVersions(undefined)).toBeNull();
  });
});

describe('resultView', () => {
  const order = (payment_status) => ({ payment_status });

  it('reads success from the order, for applied and duplicate', () => {
    expect(resultView({ outcome: 'applied', order: order('paid') })).toBe(RESULT_VIEW.PAID);
    expect(resultView({ outcome: 'duplicate', order: order('paid') })).toBe(RESULT_VIEW.PAID);
    expect(resultView({ outcome: 'ignored', order: order('paid') })).toBe(RESULT_VIEW.PAID);
  });

  it('pending keeps the buyer waiting', () => {
    expect(resultView({ outcome: 'pending', order: order('pending') })).toBe(RESULT_VIEW.PENDING);
    expect(resultView({ outcome: 'ignored', order: order('pending') })).toBe(RESULT_VIEW.PENDING);
    expect(isFinalView(RESULT_VIEW.PENDING)).toBe(false);
  });

  it('closed and late are final and never read as paid', () => {
    expect(resultView({ outcome: 'closed', order: order('unpaid') })).toBe(RESULT_VIEW.CLOSED);
    expect(resultView({ outcome: 'late', order: order('unpaid') })).toBe(RESULT_VIEW.LATE);
    expect(isFinalView(RESULT_VIEW.CLOSED)).toBe(true);
    expect(isFinalView(RESULT_VIEW.LATE)).toBe(true);
  });

  it('ignored follows the order payment status', () => {
    expect(resultView({ outcome: 'ignored', order: order('unpaid') })).toBe(RESULT_VIEW.CLOSED);
    expect(resultView({ outcome: 'ignored', order: order('refunded') })).toBe(RESULT_VIEW.REFUNDED);
  });
});
