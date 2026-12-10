import { describe, expect, it } from 'vitest';
import { ratePercent, settlementWaitingKind, showsSettlement } from '@/features/payouts/settlementView';

describe('ratePercent', () => {
  it('moves the decimal point two places in the text', () => {
    expect(ratePercent('0.0500')).toBe('5');
    expect(ratePercent('0.0625')).toBe('6.25');
    expect(ratePercent('0.1')).toBe('10');
    expect(ratePercent('0.0050')).toBe('0.5');
    expect(ratePercent('0')).toBe('0');
    expect(ratePercent('1.0000')).toBe('100');
  });

  it('gives back anything that is not a plain decimal', () => {
    expect(ratePercent('five')).toBe('five');
    expect(ratePercent(null)).toBe('');
  });
});

describe('showsSettlement', () => {
  const farmer = { my_role: 'farmer', order_status: 'confirmed', delivery_status: 'delivered' };
  it('is for the farmer once the goods are delivered or the order is complete', () => {
    expect(showsSettlement(farmer)).toBe(true);
    expect(showsSettlement({ ...farmer, delivery_status: 'in_transit', order_status: 'completed' })).toBe(true);
    expect(showsSettlement({ ...farmer, delivery_status: 'in_transit' })).toBe(false);
    expect(showsSettlement({ ...farmer, my_role: 'buyer' })).toBe(false);
  });

  it('tells a reported delivery from one that only waits', () => {
    expect(settlementWaitingKind({ acceptance_status: 'complained' })).toBe('complained');
    expect(settlementWaitingKind({ acceptance_status: 'pending' })).toBe('waiting');
  });
});
