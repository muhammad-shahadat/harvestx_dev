import { describe, expect, it } from 'vitest';
import { ROLES } from '@/lib/constants';
import {
  isReducedPool,
  runActions,
  runnableOrders,
  shipmentActions,
} from '@/features/logistics/logisticsRules';
import {
  deliveryPlanSchema,
  partnerSchema,
  pickupRecordSchema,
  receiptProofSchema,
  resolveSchema,
  runDatePassed,
  toPartnerBody,
  toPlanBody,
} from '@/features/logistics/schemas';

const NOW = new Date('2030-01-10T00:00:00Z'); // 06:00 in Dhaka

describe('run buttons', () => {
  const shipment = (status) => ({ id: status, status });

  it('lets a planned run take orders, dispatch (with an order) and cancel', () => {
    expect(runActions({ status: 'planned', shipments: [shipment('scheduled')] })).toEqual({
      add: true,
      dispatch: true,
      complete: false,
      cancel: true,
    });
    expect(runActions({ status: 'planned', shipments: [] })).toMatchObject({
      add: true,
      dispatch: false,
    });
  });

  it('completes only a dispatched run, and cancels only before any pickup', () => {
    expect(runActions({ status: 'dispatched', shipments: [shipment('scheduled')] })).toEqual({
      add: false,
      dispatch: false,
      complete: true,
      cancel: true,
    });
    expect(
      runActions({
        status: 'dispatched',
        shipments: [shipment('scheduled'), shipment('picked_up')],
      }).cancel,
    ).toBe(false);
    expect(runActions({ status: 'completed', shipments: [] })).toEqual({
      add: false,
      dispatch: false,
      complete: false,
      cancel: false,
    });
    expect(runActions({ status: 'cancelled', shipments: [] }).cancel).toBe(false);
  });
});

describe('shipment steps', () => {
  const base = { run_status: 'dispatched', order_status: 'confirmed', receipt_proofs: [] };

  it('offers pickup and a failed pickup before the goods are collected', () => {
    const steps = shipmentActions({ ...base, status: 'scheduled' }, ROLES.LOGISTICS_OPERATOR);
    expect(steps).toMatchObject({
      pickup: true,
      failedPickup: true,
      inTransit: false,
      delivered: false,
    });
  });

  it('keeps "delivered" off until a proof exists', () => {
    const without = shipmentActions({ ...base, status: 'in_transit' }, ROLES.LOGISTICS_OPERATOR);
    expect(without).toMatchObject({
      delivered: true,
      deliveredEnabled: false,
      proof: true,
      failedDelivery: true,
    });
    const withProof = shipmentActions(
      { ...base, status: 'in_transit', receipt_proofs: [{ id: 'p1' }] },
      ROLES.LOGISTICS_OPERATOR,
    );
    expect(withProof.deliveredEnabled).toBe(true);
  });

  it('offers nothing until the run has left or when the order is cancelled', () => {
    expect(
      shipmentActions({ ...base, status: 'scheduled', run_status: 'planned' }, ROLES.ADMIN).pickup,
    ).toBe(false);
    expect(
      shipmentActions({ ...base, status: 'in_transit', order_status: 'cancelled' }, ROLES.ADMIN)
        .proof,
    ).toBe(false);
  });

  it('shows "resolve exception" to an administrator only', () => {
    const exception = { ...base, status: 'delivery_exception' };
    expect(shipmentActions(exception, ROLES.ADMIN).resolve).toBe(true);
    expect(shipmentActions(exception, ROLES.LOGISTICS_OPERATOR).resolve).toBe(false);
    expect(shipmentActions({ ...base, status: 'in_transit' }, ROLES.ADMIN).resolve).toBe(false);
  });
});

describe('pools and run orders', () => {
  it('calls a pool reduced when orders left it after the threshold was met', () => {
    expect(isReducedPool({ status: 'reached', released_kg: '40.000' })).toBe(true);
    expect(isReducedPool({ status: 'reached', released_kg: '0.000' })).toBe(false);
    expect(isReducedPool({ status: 'collecting', released_kg: '40.000' })).toBe(false);
  });

  it('offers the orders that leave from the run district', () => {
    const orders = [
      { id: 'a', origin: { district_id: 1 } },
      { id: 'b', origin: { district_id: 2 } },
    ];
    expect(runnableOrders(orders, '2').map((o) => o.id)).toEqual(['b']);
    expect(runnableOrders(orders, '')).toHaveLength(2);
  });
});

describe('pickup record form', () => {
  const values = {
    actual_quantity: '118.500',
    package_count: '12',
    operator_grade: 'A',
    farmer_acknowledged: false,
    notes: '',
  };

  it('needs a photo or the farmer acknowledgement', () => {
    const none = pickupRecordSchema(0).safeParse(values);
    expect(none.success).toBe(false);
    expect(none.error.issues[0].path).toEqual(['farmer_acknowledged']);
    expect(pickupRecordSchema(1).safeParse(values).success).toBe(true);
    expect(pickupRecordSchema(0).safeParse({ ...values, farmer_acknowledged: true }).success).toBe(
      true,
    );
  });

  it('refuses a zero or badly written quantity, a bad count and a missing grade', () => {
    const ack = { ...values, farmer_acknowledged: true };
    expect(pickupRecordSchema(0).safeParse({ ...ack, actual_quantity: '0' }).success).toBe(false);
    expect(pickupRecordSchema(0).safeParse({ ...ack, actual_quantity: '1.2345' }).success).toBe(
      false,
    );
    expect(pickupRecordSchema(0).safeParse({ ...ack, package_count: '0' }).success).toBe(false);
    expect(pickupRecordSchema(0).safeParse({ ...ack, operator_grade: '' }).success).toBe(false);
  });
});

describe('proof of receipt form', () => {
  it('wants six digits for a code and a picture for photo or signature', () => {
    expect(
      receiptProofSchema(0).safeParse({ method: 'confirmation_code', code: '123456' }).success,
    ).toBe(true);
    expect(
      receiptProofSchema(0).safeParse({ method: 'confirmation_code', code: '12345' }).success,
    ).toBe(false);
    expect(receiptProofSchema(0).safeParse({ method: 'photo', code: '' }).success).toBe(false);
    expect(receiptProofSchema(1).safeParse({ method: 'photo', code: '' }).success).toBe(true);
    expect(receiptProofSchema(1).safeParse({ method: 'signature', code: '' }).success).toBe(true);
  });
});

describe('delivery plan form', () => {
  const plan = {
    delivery_charge: '120.50',
    pickup_start: '2030-01-11T09:00',
    pickup_end: '2030-01-11T13:00',
    delivery_start: '2030-01-11T14:00',
    delivery_end: '2030-01-12T18:00',
  };

  it('accepts a good plan and sends the charge as typed with UTC windows', () => {
    expect(deliveryPlanSchema(NOW).safeParse(plan).success).toBe(true);
    expect(toPlanBody(plan)).toEqual({
      delivery_charge: '120.50',
      pickup_window_start: '2030-01-11T03:00:00.000Z',
      pickup_window_end: '2030-01-11T07:00:00.000Z',
      delivery_window_start: '2030-01-11T08:00:00.000Z',
      delivery_window_end: '2030-01-12T12:00:00.000Z',
    });
  });

  it('checks the windows like the server', () => {
    const paths = (values) =>
      deliveryPlanSchema(NOW)
        .safeParse(values)
        .error?.issues.map((i) => i.path[0]);
    expect(paths({ ...plan, delivery_charge: '12.345' })).toContain('delivery_charge');
    expect(paths({ ...plan, pickup_end: '2030-01-11T08:00' })).toContain('pickup_end');
    expect(
      paths({ ...plan, pickup_start: '2029-12-01T09:00', pickup_end: '2029-12-01T10:00' }),
    ).toContain('pickup_end');
    expect(paths({ ...plan, delivery_start: '2030-01-11T08:00' })).toContain('delivery_start');
    expect(paths({ ...plan, delivery_end: '2030-01-11T12:00' })).toContain('delivery_end');
  });
});

describe('other forms', () => {
  it('needs a refund amount to cancel and a new time to reschedule', () => {
    const base = {
      reason: 'Road closed',
      notes: '',
      rescheduled_to: '',
      refund_amount: '',
      affects_product_value: true,
    };
    expect(resolveSchema(NOW).safeParse({ ...base, resolution: 'reschedule' }).success).toBe(false);
    expect(
      resolveSchema(NOW).safeParse({
        ...base,
        resolution: 'reschedule',
        rescheduled_to: '2030-01-11T09:00',
      }).success,
    ).toBe(true);
    expect(resolveSchema(NOW).safeParse({ ...base, resolution: 'cancel' }).success).toBe(false);
    expect(
      resolveSchema(NOW).safeParse({ ...base, resolution: 'cancel', refund_amount: '0' }).success,
    ).toBe(true);
  });

  it('checks a partner phone and sends only what changed on an edit', () => {
    const partner = {
      name: 'Fast Trucks',
      contact_phone: '01712345678',
      vehicle_type: 'Pickup',
      vehicle_reg: null,
      notes: null,
      is_active: true,
    };
    const values = {
      name: 'Fast Trucks',
      contact_phone: '01712345678',
      vehicle_type: 'Pickup',
      vehicle_reg: '',
      notes: '',
      is_active: true,
    };
    expect(partnerSchema.safeParse(values).success).toBe(true);
    expect(partnerSchema.safeParse({ ...values, contact_phone: '12345' }).success).toBe(false);
    expect(toPartnerBody(values, partner)).toEqual({});
    expect(toPartnerBody({ ...values, name: 'Faster', is_active: false }, partner)).toEqual({
      name: 'Faster',
      is_active: false,
    });
    expect(toPartnerBody({ ...values, vehicle_reg: 'DHA-11' }, null)).toMatchObject({
      vehicle_reg: 'DHA-11',
      notes: null,
    });
  });

  it('knows a run date in the past', () => {
    expect(runDatePassed('2030-01-09', NOW)).toBe(true);
    expect(runDatePassed('2030-01-10', NOW)).toBe(false);
  });
});
