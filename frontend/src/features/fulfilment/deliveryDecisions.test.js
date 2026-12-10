import { describe, expect, it } from 'vitest';
import {
  countdownUnits,
  isDifferenceDue,
  isExcessPending,
  remainingTime,
} from '@/features/fulfilment/deliveryDecisions';

const excess = (decision, extra = {}) => ({
  kind: 'excess',
  within_tolerance: false,
  buyer_decision: decision,
  ...extra,
});
const paid = { status: 'succeeded', is_late: false };

describe('the excess decision', () => {
  it('is open only while the server says pending', () => {
    expect(isExcessPending(excess('pending'))).toBe(true);
    expect(isExcessPending(excess('approved'))).toBe(false);
    expect(isExcessPending(excess('declined'))).toBe(false);
    expect(isExcessPending(null)).toBe(false);
  });

  it('is never asked for a shortage or an excess inside the tolerance', () => {
    expect(isExcessPending(excess('pending', { kind: 'shortage' }))).toBe(false);
    expect(isExcessPending(excess('pending', { within_tolerance: true }))).toBe(false);
  });
});

describe('the difference after an approved extra', () => {
  it('is due while only the first payment succeeded', () => {
    expect(isDifferenceDue(excess('approved'), [paid])).toBe(true);
  });

  it('is paid once a second payment succeeded', () => {
    expect(isDifferenceDue(excess('approved'), [paid, paid])).toBe(false);
  });

  it('does not count failed, cancelled or refund-bound late attempts', () => {
    const attempts = [
      paid,
      { status: 'failed', is_late: false },
      { status: 'cancelled', is_late: false },
      { status: 'succeeded', is_late: true, late_resolution: 'refund_required' },
    ];
    expect(isDifferenceDue(excess('approved'), attempts)).toBe(true);
    expect(
      isDifferenceDue(excess('approved'), [
        paid,
        { status: 'succeeded', is_late: true, late_resolution: 'reinstated' },
      ]),
    ).toBe(false);
  });

  it('is not offered before the payments are known or when nothing was approved', () => {
    expect(isDifferenceDue(excess('approved'), undefined)).toBe(false);
    expect(isDifferenceDue(excess('declined'), [paid])).toBe(false);
    expect(isDifferenceDue(excess('pending'), [paid])).toBe(false);
  });
});

describe('the inspection countdown', () => {
  const now = Date.parse('2030-01-10T00:00:00Z');

  it('splits the time left', () => {
    expect(remainingTime('2030-01-11T03:04:05Z', now)).toEqual({
      expired: false,
      days: 1,
      hours: 3,
      minutes: 4,
      seconds: 5,
    });
  });

  it('is expired at the end, after it and for a date it cannot read', () => {
    expect(remainingTime('2030-01-10T00:00:00Z', now).expired).toBe(true);
    expect(remainingTime('2030-01-09T00:00:00Z', now).expired).toBe(true);
    expect(remainingTime('not a date', now).expired).toBe(true);
  });

  it('shows days and hours far away, hours and minutes later, minutes and seconds in the last hour', () => {
    const units = (iso) => countdownUnits(remainingTime(iso, now)).map(([unit]) => unit);
    expect(units('2030-01-12T05:00:00Z')).toEqual(['day', 'hour']);
    expect(units('2030-01-10T05:30:00Z')).toEqual(['hour', 'minute']);
    expect(units('2030-01-10T00:30:10Z')).toEqual(['minute', 'second']);
  });
});
