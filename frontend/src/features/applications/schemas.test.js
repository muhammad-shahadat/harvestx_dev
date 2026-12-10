import { describe, expect, it } from 'vitest';
import {
  FARMER_STEP_FIELDS,
  buildApplicationFormData,
  buyerSchema,
  checkFarmerPhotos,
  farmerDetailsSchema,
  farmerSchema,
  locationSchema,
  normalizeCardNumber,
} from '@/features/applications/schemas';

const details = { full_name: 'Karim', farm_address: 'Village road', farmer_card_number: '123456789' };

describe('farmer application steps', () => {
  it('step 1 needs name, farm address and a card number of 6 to 20 digits', () => {
    expect(farmerDetailsSchema.safeParse(details).success).toBe(true);
    expect(farmerDetailsSchema.safeParse({ ...details, full_name: ' ' }).success).toBe(false);
    expect(farmerDetailsSchema.safeParse({ ...details, farm_address: '' }).success).toBe(false);
    expect(farmerDetailsSchema.safeParse({ ...details, farmer_card_number: '12345' }).success).toBe(false);
    expect(farmerDetailsSchema.safeParse({ ...details, farmer_card_number: '1'.repeat(21) }).success).toBe(false);
    expect(farmerDetailsSchema.safeParse({ ...details, farmer_card_number: 'abc12345' }).success).toBe(false);
  });

  it('accepts Bengali digits, spaces and hyphens in the card number, like the server', () => {
    expect(normalizeCardNumber('১২৩ ৪৫-৬৭৮')).toBe('12345678');
    expect(farmerDetailsSchema.safeParse({ ...details, farmer_card_number: '১২৩-৪৫৬ ৭৮৯' }).success).toBe(true);
  });

  it('step 2 needs district and upazila', () => {
    expect(locationSchema.safeParse({ district_id: '', upazila_id: '' }).success).toBe(false);
    expect(locationSchema.safeParse({ district_id: '3', upazila_id: '' }).success).toBe(false);
    expect(locationSchema.safeParse({ district_id: '3', upazila_id: '9' }).success).toBe(true);
  });

  it('lists the fields of each step, all inside the full schema', () => {
    const shape = Object.keys(farmerSchema.shape);
    for (const field of FARMER_STEP_FIELDS.flat()) expect(shape).toContain(field);
  });

  it('step 3 needs the front of the card', () => {
    expect(checkFarmerPhotos({ farmer_card_front: [], farmer_card_back: [{}] })).toBe('applications.frontRequired');
    expect(checkFarmerPhotos({ farmer_card_front: [{}] })).toBeNull();
  });

  it('sends the card number in the one form the server stores, and each file under its field name', () => {
    const front = new File(['x'], 'front.jpg', { type: 'image/jpeg' });
    const form = buildApplicationFormData(
      'farmer',
      { ...details, farmer_card_number: '১২৩ ৪৫৬৭', district_id: '3', upazila_id: '9' },
      [{ name: 'farmer_card_front', file: front }],
    );
    expect(form.get('farmer_card_number')).toBe('1234567');
    expect(form.get('district_id')).toBe('3');
    expect(form.get('farmer_card_front')).toBeInstanceOf(File);
  });
});

describe('buyerSchema', () => {
  const buyer = {
    business_name: 'Green Mart',
    business_type: 'retailer',
    contact_person: 'Salma',
    mobile: '01712345678',
    address_line: 'Market road',
    district_id: '3',
    upazila_id: '9',
  };

  it('accepts a complete form', () => {
    expect(buyerSchema.safeParse(buyer).success).toBe(true);
  });

  it('refuses an unknown business type and a bad mobile number', () => {
    expect(buyerSchema.safeParse({ ...buyer, business_type: 'bank' }).success).toBe(false);
    expect(buyerSchema.safeParse({ ...buyer, business_type: '' }).success).toBe(false);
    expect(buyerSchema.safeParse({ ...buyer, mobile: '0123' }).success).toBe(false);
  });
});
