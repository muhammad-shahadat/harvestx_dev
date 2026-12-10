import { describe, expect, it } from 'vitest';
import { adjustmentOutcome } from '@/features/fulfilment/pickupRecord';
import { readyBlockedReason, showsPickupCard } from '@/features/fulfilment/pickupRules';
import {
  emptyPickupForm,
  pickupPreparationSchema,
  toPickupBody,
  toPickupForm,
} from '@/features/fulfilment/schemas';

const NOW = new Date('2026-12-09T05:00:00Z');
const valid = {
  pickup_location: 'Savar bazaar, near the mosque',
  window_start: '2026-12-20T09:00',
  window_end: '2026-12-20T17:00',
  packaging_details: '40 kg jute sacks',
  package_count: '12',
};
const messages = (values) => {
  const result = pickupPreparationSchema(NOW).safeParse(values);
  return result.success ? [] : result.error.issues.map((i) => `${i.path[0]}:${i.message}`);
};

describe('pickupPreparationSchema', () => {
  it('accepts a complete form', () => {
    expect(messages(valid)).toEqual([]);
  });
  it('asks for every field', () => {
    expect(messages(emptyPickupForm)).toEqual(
      expect.arrayContaining([
        'pickup_location:validation.required',
        'window_start:validation.required',
        'window_end:validation.required',
        'packaging_details:validation.required',
        'package_count:validation.required',
      ]),
    );
  });
  it('wants the window to end after it starts and in the future', () => {
    expect(messages({ ...valid, window_end: '2026-12-20T09:00' })).toEqual([
      'window_end:fulfilment.pickup.errors.endBeforeStart',
    ]);
    expect(
      messages({ ...valid, window_start: '2026-12-01T09:00', window_end: '2026-12-02T09:00' }),
    ).toEqual(['window_end:fulfilment.pickup.errors.endPast']);
  });
  it('takes a whole package count from 1 to 100000', () => {
    for (const bad of ['0', '1.5', '-2', 'abc', '100001']) {
      expect(messages({ ...valid, package_count: bad })).toEqual([
        'package_count:fulfilment.pickup.errors.count',
      ]);
    }
    expect(messages({ ...valid, package_count: '100000' })).toEqual([]);
  });
  it('limits the place and the packaging text', () => {
    expect(messages({ ...valid, pickup_location: 'x'.repeat(301) })).toEqual([
      'pickup_location:validation.tooLong',
    ]);
    expect(messages({ ...valid, packaging_details: 'x'.repeat(1001) })).toEqual([
      'packaging_details:validation.tooLong',
    ]);
  });
});

describe('pickup body and form', () => {
  it('sends the window as UTC instants and the count as a number', () => {
    expect(toPickupBody({ ...valid, pickup_location: '  Savar  ' })).toEqual({
      pickup_location: 'Savar',
      pickup_window_start: '2026-12-20T03:00:00.000Z',
      pickup_window_end: '2026-12-20T11:00:00.000Z',
      packaging_details: '40 kg jute sacks',
      package_count: 12,
    });
  });
  it('fills the form back from a saved preparation', () => {
    expect(
      toPickupForm({
        pickup_location: 'Savar',
        pickup_window_start: '2026-12-20T03:00:00Z',
        pickup_window_end: '2026-12-20T11:00:00Z',
        packaging_details: 'Sacks',
        package_count: 12,
      }),
    ).toEqual({
      pickup_location: 'Savar',
      window_start: '2026-12-20T09:00',
      window_end: '2026-12-20T17:00',
      packaging_details: 'Sacks',
      package_count: '12',
    });
    expect(toPickupForm(null)).toEqual(emptyPickupForm);
  });
});

describe('readyBlockedReason', () => {
  const order = { my_role: 'farmer', order_status: 'confirmed', payment_status: 'paid', delivery_status: 'scheduled' };
  const preparation = { ready_at: null };
  it('is open only for a paid, saved, unchanged preparation', () => {
    expect(readyBlockedReason({ order, preparation })).toBeNull();
  });
  it('says why it is closed, in order', () => {
    expect(readyBlockedReason({ order: { ...order, payment_status: 'unpaid' }, preparation })).toBe('unpaid');
    expect(readyBlockedReason({ order: { ...order, order_status: 'awaiting_payment' }, preparation })).toBe('notInProgress');
    expect(readyBlockedReason({ order, preparation: null })).toBe('noPreparation');
    expect(readyBlockedReason({ order, preparation, dirty: true })).toBe('unsaved');
    expect(readyBlockedReason({ order: { ...order, delivery_status: 'ready_for_pickup' }, preparation })).toBe('alreadyReady');
    expect(readyBlockedReason({ order, preparation: { ready_at: '2026-12-09T00:00:00Z' } })).toBe('alreadyReady');
  });
});

describe('showsPickupCard', () => {
  const order = { my_role: 'farmer', order_status: 'confirmed', delivery_status: 'scheduled' };
  it('is for the farmer, before the goods are collected', () => {
    expect(showsPickupCard(order)).toBe(true);
    expect(showsPickupCard({ ...order, my_role: 'buyer' })).toBe(false);
    expect(showsPickupCard({ ...order, delivery_status: 'picked_up' })).toBe(false);
    expect(showsPickupCard({ ...order, order_status: 'cancelled' })).toBe(false);
  });
});

describe('adjustmentOutcome', () => {
  it('names each result of a pickup', () => {
    expect(adjustmentOutcome(null)).toBeNull();
    expect(adjustmentOutcome({ kind: 'shortage', within_tolerance: true })).toBe('shortageWithin');
    expect(adjustmentOutcome({ kind: 'shortage', within_tolerance: false })).toBe('shortageRefund');
    expect(adjustmentOutcome({ kind: 'excess', within_tolerance: true })).toBe('excessWithin');
    expect(adjustmentOutcome({ kind: 'excess', within_tolerance: false, buyer_decision: 'pending' })).toBe('excessPending');
    expect(adjustmentOutcome({ kind: 'excess', within_tolerance: false, buyer_decision: 'approved' })).toBe('excessApproved');
    expect(adjustmentOutcome({ kind: 'excess', within_tolerance: false, buyer_decision: 'declined' })).toBe('excessDeclined');
  });
});
