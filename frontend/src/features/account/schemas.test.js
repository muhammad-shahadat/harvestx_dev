import { describe, expect, it } from 'vitest';
import { addressSchema, emptyAddress, fromAddress, profileSchema, toAddressBody, toProfileBody } from '@/features/account/schemas';

const valid = { ...emptyAddress, district_id: '12', upazila_id: '345', address_line: 'House 4, Road 2' };
const messages = (result) => result.error.issues.map((i) => i.message);

describe('addressSchema', () => {
  it('accepts a full address', () => {
    expect(addressSchema.safeParse(valid).success).toBe(true);
  });

  it('needs district, upazila and address line', () => {
    const result = addressSchema.safeParse(emptyAddress);
    expect(result.success).toBe(false);
    expect(messages(result)).toEqual(expect.arrayContaining(['validation.required']));
    expect(result.error.issues.map((i) => i.path[0])).toEqual(
      expect.arrayContaining(['district_id', 'upazila_id', 'address_line']),
    );
  });

  it('limits the lengths the server limits', () => {
    expect(addressSchema.safeParse({ ...valid, address_line: 'a'.repeat(301) }).success).toBe(false);
    expect(addressSchema.safeParse({ ...valid, label: 'a'.repeat(51) }).success).toBe(false);
    expect(addressSchema.safeParse({ ...valid, landmark: 'a'.repeat(201) }).success).toBe(false);
  });

  it('refuses a purpose the server does not know', () => {
    expect(addressSchema.safeParse({ ...valid, purpose: 'sell' }).success).toBe(false);
  });

  it('builds the request body: ids as numbers, empty optional text as null', () => {
    expect(toAddressBody({ ...valid, is_default: true })).toEqual({
      label: null,
      district_id: 12,
      upazila_id: 345,
      address_line: 'House 4, Road 2',
      landmark: null,
      purpose: 'both',
      is_default: true,
    });
  });

  it('turns a saved address back into form values', () => {
    expect(
      fromAddress({
        label: null, district_id: 12, upazila_id: 345, address_line: 'x', landmark: 'near mosque', purpose: 'pickup', is_default: false,
      }),
    ).toMatchObject({ label: '', district_id: '12', upazila_id: '345', landmark: 'near mosque', purpose: 'pickup' });
  });
});

describe('profileSchema', () => {
  it('lets the mobile number be empty (it is removed) or a Bangladesh number', () => {
    const base = { full_name: 'Rahim', preferred_language: 'bn' };
    expect(profileSchema.safeParse({ ...base, mobile_number: '' }).success).toBe(true);
    expect(profileSchema.safeParse({ ...base, mobile_number: '01712345678' }).success).toBe(true);
    expect(profileSchema.safeParse({ ...base, mobile_number: '12345' }).success).toBe(false);
    expect(toProfileBody({ ...base, mobile_number: '' }).mobile_number).toBeNull();
  });
});
