import { describe, expect, it } from 'vitest';
import {
  compareDecimal,
  createOrderSchema,
  earliestDeliveryDate,
  toOrderBody,
} from '@/features/orders/schemas';

const TODAY = '2026-12-08';
const terms = {
  min_purchase_quantity: '10.000',
  available_quantity: '100.000',
  availability_date: '2026-12-10',
  asking_price: '45.00',
};
const valid = {
  quantity: '20',
  proposed_price: '44.50',
  address_id: 'a1',
  requested_delivery_date: '2026-12-12',
  note: '',
};

const messages = (schema, values) => {
  const result = schema.safeParse(values);
  return result.success ? [] : result.error.issues.map((i) => `${i.path[0]}:${i.message}`);
};

describe('compareDecimal', () => {
  it('compares as numbers, not as text, without floats', () => {
    expect(compareDecimal('9', '10')).toBe(-1);
    expect(compareDecimal('10.000', '10')).toBe(0);
    expect(compareDecimal('10.001', '10')).toBe(1);
    expect(compareDecimal('0.1', '0.10')).toBe(0);
    expect(compareDecimal('99999999999.999', '99999999999.998')).toBe(1);
  });
});

describe('order form schema', () => {
  const schema = createOrderSchema(terms, TODAY);

  it('accepts a complete order', () => {
    expect(messages(schema, valid)).toEqual([]);
  });

  it('refuses a delivery date before today in Dhaka', () => {
    expect(messages(schema, { ...valid, requested_delivery_date: '2026-12-07' })).toContain(
      'requested_delivery_date:orders.errors.datePast',
    );
    // Today itself passes the "not in the past" rule; here the harvest date is later, so it fails that one instead.
    const noHarvestDate = createOrderSchema({ ...terms, availability_date: '2026-12-01' }, TODAY);
    expect(messages(noHarvestDate, { ...valid, requested_delivery_date: TODAY })).toEqual([]);
  });

  it('refuses a date before the crop is ready', () => {
    expect(messages(schema, { ...valid, requested_delivery_date: '2026-12-09' })).toEqual([
      'requested_delivery_date:orders.errors.dateBeforeHarvest',
    ]);
  });

  it('wants a quantity at or above the listing minimum', () => {
    expect(messages(schema, { ...valid, quantity: '9.999' })).toEqual([
      'quantity:orders.errors.belowMinimum',
    ]);
    expect(messages(schema, { ...valid, quantity: '9' })).toEqual([
      'quantity:orders.errors.belowMinimum',
    ]);
    expect(messages(schema, { ...valid, quantity: '10' })).toEqual([]);
    expect(messages(schema, { ...valid, quantity: '10.000' })).toEqual([]);
  });

  it('refuses more than the stock, zero and badly typed numbers', () => {
    expect(messages(schema, { ...valid, quantity: '100.001' })).toEqual([
      'quantity:orders.errors.aboveStock',
    ]);
    expect(messages(schema, { ...valid, quantity: '0' })).toContain('quantity:validation.positive');
    expect(messages(schema, { ...valid, quantity: '1.2345' })).toContain(
      'quantity:validation.number',
    );
    expect(messages(schema, { ...valid, quantity: '' })).toContain('quantity:validation.required');
  });

  it('does not check a minimum the listing does not give', () => {
    const open = createOrderSchema(
      { ...terms, min_purchase_quantity: null, available_quantity: null },
      TODAY,
    );
    expect(messages(open, { ...valid, quantity: '0.5' })).toEqual([]);
  });

  it('needs a proposed price only when the listing has no asking price', () => {
    expect(messages(schema, { ...valid, proposed_price: '' })).toEqual([]);
    const onRequest = createOrderSchema({ ...terms, asking_price: null }, TODAY);
    expect(messages(onRequest, { ...valid, proposed_price: '' })).toEqual([
      'proposed_price:validation.required',
    ]);
    expect(messages(schema, { ...valid, proposed_price: '12.345' })).toContain(
      'proposed_price:validation.number',
    );
  });

  it('needs an address and keeps the note short', () => {
    expect(messages(schema, { ...valid, address_id: '' })).toContain(
      'address_id:validation.required',
    );
    expect(messages(schema, { ...valid, note: 'x'.repeat(1001) })).toContain(
      'note:validation.tooLong',
    );
  });
});

describe('order helpers', () => {
  it('the earliest delivery date is today, or the harvest date when that is later', () => {
    expect(earliestDeliveryDate('2026-12-10', TODAY)).toBe('2026-12-10');
    expect(earliestDeliveryDate('2026-12-01', TODAY)).toBe(TODAY);
    expect(earliestDeliveryDate(null, TODAY)).toBe(TODAY);
  });

  it('builds the body: a chat names its conversation, an offer its offer, never both; no price when empty', () => {
    const base = { ...valid, proposed_price: '', note: '  ' };
    expect(toOrderBody(base, { listingId: 'l1', conversationId: 'c1', offerId: null })).toEqual({
      listing_id: 'l1',
      quantity: '20',
      address_id: 'a1',
      requested_delivery_date: '2026-12-12',
      conversation_id: 'c1',
    });
    expect(
      toOrderBody(valid, { listingId: 'l1', conversationId: null, offerId: 'o1' }),
    ).toMatchObject({
      offer_id: 'o1',
      proposed_price: '44.50',
    });
    expect(
      toOrderBody(valid, { listingId: 'l1', conversationId: null, offerId: 'o1' }),
    ).not.toHaveProperty('conversation_id');
  });
});
