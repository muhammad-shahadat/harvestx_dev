import { describe, expect, it } from 'vitest';
import {
  demandRequestSchema,
  emptyDemandRequest,
  emptyOffer,
  offerSchema,
  toDemandRequestBody,
  toOfferBody,
  toOfferEditBody,
} from '@/features/demand/schemas';

const TODAY = '2026-12-09';
const request = {
  ...emptyDemandRequest,
  crop_id: '3',
  quantity: '120',
  unit_id: '1',
  district_id: '5',
  upazila_id: '40',
  required_by: '2026-12-20',
};
const offer = { ...emptyOffer, price_per_unit: '45.50', quantity: '100', unit_id: '1', available_on: '2026-12-15' };

describe('demandRequestSchema', () => {
  const schema = demandRequestSchema(TODAY);
  it('accepts a full request with no target price and no notes', () => {
    expect(schema.safeParse(request).success).toBe(true);
  });
  it('refuses a required-by date before today in Dhaka', () => {
    const result = schema.safeParse({ ...request, required_by: '2026-12-08' });
    expect(result.error.issues[0].message).toBe('demand.errors.datePast');
    expect(schema.safeParse({ ...request, required_by: TODAY }).success).toBe(true);
  });
  it('refuses a zero quantity, a bad price and too long notes', () => {
    expect(schema.safeParse({ ...request, quantity: '0' }).success).toBe(false);
    expect(schema.safeParse({ ...request, max_price_per_unit: '4.555' }).success).toBe(false);
    expect(schema.safeParse({ ...request, notes: 'a'.repeat(1001) }).success).toBe(false);
  });
  it('sends ids as numbers and leaves out an empty price and notes', () => {
    expect(toDemandRequestBody(request)).toEqual({
      crop_id: 3,
      quantity: '120',
      unit_id: 1,
      district_id: 5,
      upazila_id: 40,
      required_by: '2026-12-20',
    });
    expect(toDemandRequestBody({ ...request, max_price_per_unit: ' 40 ', notes: ' hi ' })).toMatchObject({
      max_price_per_unit: '40',
      notes: 'hi',
    });
  });
});

describe('offerSchema', () => {
  const schema = offerSchema(TODAY);
  it('accepts an offer without a listing or note', () => {
    expect(schema.safeParse(offer).success).toBe(true);
  });
  it('needs a price and refuses a date before today', () => {
    expect(schema.safeParse({ ...offer, price_per_unit: '' }).success).toBe(false);
    expect(schema.safeParse({ ...offer, available_on: '2026-12-01' }).error.issues[0].message).toBe('demand.errors.availablePast');
  });
  it('builds the create body and the edit body (null clears the listing and the note)', () => {
    expect(toOfferBody(offer)).toEqual({ quantity: '100', unit_id: 1, price_per_unit: '45.50', available_on: '2026-12-15' });
    expect(toOfferBody({ ...offer, listing_id: 'abc', note: 'fresh' })).toMatchObject({ listing_id: 'abc', note: 'fresh' });
    expect(toOfferEditBody(offer)).toMatchObject({ listing_id: null, note: null });
  });
});
