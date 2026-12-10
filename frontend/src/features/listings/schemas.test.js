import { describe, expect, it } from 'vitest';
import { stockAdjustSchema, toStockBody } from '@/features/listings/schemas';

const valid = { direction: 'add', amount: '12.5', reason: 'Harvested more' };

describe('stockAdjustSchema', () => {
  it('accepts an amount with up to 3 decimals and a reason', () => {
    expect(stockAdjustSchema.safeParse(valid).success).toBe(true);
    expect(stockAdjustSchema.safeParse({ ...valid, amount: '0.001' }).success).toBe(true);
  });

  it('refuses zero, a fourth decimal, a sign or letters in the amount', () => {
    for (const amount of ['0', '0.000', '1.2345', '-5', 'abc', '']) {
      expect(stockAdjustSchema.safeParse({ ...valid, amount }).success).toBe(false);
    }
  });

  it('needs a reason', () => {
    expect(stockAdjustSchema.safeParse({ ...valid, reason: '  ' }).success).toBe(false);
  });
});

describe('toStockBody', () => {
  it('sends a signed string, negative for a removal', () => {
    expect(toStockBody(valid)).toEqual({ delta: '12.5', reason: 'Harvested more' });
    expect(toStockBody({ ...valid, direction: 'remove', amount: '5' })).toEqual({ delta: '-5', reason: 'Harvested more' });
  });
});
