import { describe, expect, it } from 'vitest';
import { complaintBlock, evidenceOf } from '@/features/complaints/complaintRules';
import { complaintSchema, toComplaintFormData } from '@/features/complaints/schemas';

const NOW = Date.parse('2030-01-10T12:00:00Z');
const delivered = (extra = {}) => ({
  my_role: 'buyer',
  order_status: 'confirmed',
  delivery_status: 'delivered',
  acceptance_status: 'pending',
  inspection_ends_at: '2030-01-11T12:00:00Z',
  ...extra,
});

describe('complaintBlock', () => {
  it('is open inside the inspection period', () => {
    expect(complaintBlock(delivered(), NOW)).toBeNull();
  });

  it('is closed once inspection_ends_at has passed', () => {
    expect(complaintBlock(delivered({ inspection_ends_at: '2030-01-10T11:59:59Z' }), NOW)).toBe('ended');
    expect(complaintBlock(delivered({ inspection_ends_at: '2030-01-10T12:00:00Z' }), NOW)).toBe('ended');
  });

  it('says why when the delivery was already answered or is not there yet', () => {
    expect(complaintBlock(delivered({ acceptance_status: 'complained' }), NOW)).toBe('complained');
    expect(complaintBlock(delivered({ acceptance_status: 'accepted' }), NOW)).toBe('accepted');
    expect(complaintBlock(delivered({ acceptance_status: 'auto_accepted' }), NOW)).toBe('accepted');
    expect(complaintBlock(delivered({ delivery_status: 'in_transit' }), NOW)).toBe('notOpen');
    expect(complaintBlock(delivered({ my_role: 'farmer' }), NOW)).toBe('notBuyer');
  });
});

describe('evidenceOf', () => {
  const evidence = [
    { attachment_id: 'a', response_id: null },
    { attachment_id: 'b', response_id: 'r1' },
    { attachment_id: 'c', response_id: 'r1' },
  ];
  it('splits the complaint photos from those of one reply', () => {
    expect(evidenceOf(evidence).map((e) => e.attachment_id)).toEqual(['a']);
    expect(evidenceOf(evidence, 'r1').map((e) => e.attachment_id)).toEqual(['b', 'c']);
    expect(evidenceOf(undefined)).toEqual([]);
  });
});

describe('complaintSchema', () => {
  const schema = complaintSchema({ quantity: '120.000' });
  const valid = { type: 'damage', description: 'Crates were crushed', affected_quantity: '20' };
  const messages = (values) => {
    const result = schema.safeParse(values);
    return result.success ? [] : result.error.issues.map((i) => `${i.path[0]}:${i.message}`);
  };

  it('accepts a full report', () => {
    expect(messages(valid)).toEqual([]);
  });

  it('wants a type from the list, a description and a quantity', () => {
    expect(messages({ ...valid, type: '' })).toContain('type:validation.required');
    expect(messages({ ...valid, type: 'lost' })).toContain('type:validation.required');
    expect(messages({ ...valid, description: '   ' })).toContain('description:validation.required');
    expect(messages({ ...valid, affected_quantity: '' })).toContain('affected_quantity:validation.required');
  });

  it('keeps the quantity above zero and no larger than the order', () => {
    expect(messages({ ...valid, affected_quantity: 'abc' })).toContain('affected_quantity:validation.number');
    expect(messages({ ...valid, affected_quantity: '0' })).toContain('affected_quantity:validation.positive');
    expect(messages({ ...valid, affected_quantity: '120.001' })).toContain(
      'affected_quantity:complaints.form.errors.quantityTooLarge',
    );
    expect(messages({ ...valid, affected_quantity: '120' })).toEqual([]);
  });

  it('refuses a description over 2000 characters', () => {
    expect(messages({ ...valid, description: 'x'.repeat(2001) })).toContain('description:validation.tooLong');
  });
});

describe('toComplaintFormData', () => {
  it('sends the quantity as typed and one `evidence` part per photo', () => {
    const photo = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const form = toComplaintFormData(
      { type: 'damage', description: ' broken ', affected_quantity: '20.5 ' },
      [photo, photo],
    );
    expect(form.get('type')).toBe('damage');
    expect(form.get('description')).toBe('broken');
    expect(form.get('affected_quantity')).toBe('20.5');
    expect(form.getAll('evidence')).toHaveLength(2);
  });
});
