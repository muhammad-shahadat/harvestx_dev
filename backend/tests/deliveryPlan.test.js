// FR-26c, FR-26d, FR-23a, FR-23c, FR-35d, FR-27a, decision 13: operations price and schedule
// agreed orders before payment, and see which orders wait for a plan or for a run.
//
// Orders, snapshots, plans, history, audit entries and promotions used by a snapshot stay on the
// database (see orderResponses.test.js); promotions are switched off and accounts retired.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, createCleanup } from './helpers/index.js';
import { as } from './helpers/data.js';
import { auditOf, fieldsIn } from './helpers/admin.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import {
  notificationsOf,
  orderBody,
  orderRow,
  placeOrder,
  setRoute,
  setUpOrderParties,
} from './helpers/orders.js';
import { acceptAs, resetAggregation, setThreshold } from './helpers/aggregation.js';
import {
  createPromotion,
  deliveryHistoryOf,
  endPaymentPeriod,
  findInStage,
  money,
  openPayment,
  planBody,
  planOf,
  putPlan,
  setPaymentState,
  snapshotsOf,
  stopPromotions,
} from './helpers/delivery.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';

const cleanup = createCleanup();
const keep = createCleanup();
const promotions = [];

let world;
let listing;
let operator;
let logisticsAdmin;
let settingsAdmin;
let district;
let crop;

const newOrder = (overrides = {}) =>
  placeOrder(world.buyer, orderBody(listing.id, world.buyerAddressId, overrides));

// With no threshold, an accepted order goes straight to Awaiting Payment (FR-16d).
const awaitingPayment = async (overrides) => {
  const order = await newOrder(overrides);
  const res = await acceptAs(world.farmer, order.id, world.versions);
  assert.equal(res.status, 200);
  assert.equal(res.body.payload.order_status, 'awaiting_payment');
  return order;
};

const promotion = async (fields) => {
  const row = await createPromotion(settingsAdmin.id, fields);
  promotions.push(row.id);
  return row;
};

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  district = world.origin.district_id;
  crop = world.ids.crop_id;
  listing = await world.liveListing({ available_quantity: '1000' });
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  logisticsAdmin = await createAdmin(['logistics']);
  settingsAdmin = await createAdmin(['settings']);
  cleanup.track('aggregation_thresholds', 'set_by', settingsAdmin.id);
  // The fee guide shown to operations (FR-26b).
  await setRoute(cleanup, district, world.destination.district_id, { base_fee: '120.00' });
});

beforeEach(async () => {
  await resetRateLimits();
  await resetAggregation(district, crop);
});

after(async () => {
  try {
    await stopPromotions(promotions);
    await resetAggregation(district, crop);
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('access to the operations screens', () => {
  it('refuses anyone without the logistics permission', async () => {
    const order = await awaitingPayment();
    const refused = [
      world.buyer,
      world.farmer,
      await createAccount({ cleanup }),
      await createAdmin(['settings'], { cleanup }),
      await createAccount({ cleanup, role: 'logistics_operator', permissions: ['reports'] }),
    ];
    for (const user of refused) {
      assert.equal((await as(user, 'get', '/logistics/orders')).status, 403);
      assert.equal((await putPlan(user, order.id)).status, 403);
    }
    assert.equal(await planOf(order.id), null);
  });

  it('is open to an administrator and a logistics operator holding logistics', async () => {
    for (const user of [operator, logisticsAdmin]) {
      const res = await as(user, 'get', '/logistics/orders?stage=awaiting_assignment');
      assert.equal(res.status, 200);
      assert.equal(res.headers['cache-control'], 'no-store');
    }
  });

  it('validates the queue filter', async () => {
    const res = await as(operator, 'get', '/logistics/orders?stage=everything&limit=500');
    assert.equal(res.status, 422);
    assert.deepEqual(fieldsIn(res), ['limit', 'stage']);
  });
});

describe('FR-26c validating a plan', () => {
  it('refuses bad charges and windows', async () => {
    const order = await awaitingPayment();
    const cases = [
      [{ delivery_charge: undefined }, ['delivery_charge']],
      [{ delivery_charge: 150 }, ['delivery_charge']],
      [{ delivery_charge: '-1.00' }, ['delivery_charge']],
      [{ delivery_charge: '1.234' }, ['delivery_charge']],
      [{ delivery_charge: '1000000000000.00' }, ['delivery_charge']],
      [{ pickup_window_start: '2027-01-01 10:00' }, ['pickup_window_start']],
      [{ pickup_window_end: '2027-02-30T10:00:00Z' }, ['pickup_window_end']],
      // A bare local time would be read as UTC.
      [{ delivery_window_start: '2027-01-01T10:00:00' }, ['delivery_window_start']],
    ];
    for (const [overrides, fields] of cases) {
      const res = await putPlan(operator, order.id, planBody(overrides));
      assert.equal(res.status, 422, JSON.stringify(overrides));
      assert.equal(res.body.code, 'VALIDATION_FAILED');
      assert.deepEqual(fieldsIn(res), fields, JSON.stringify(overrides));
    }
    assert.equal((await putPlan(operator, 'not-an-id')).status, 422);
    assert.equal(await planOf(order.id), null);
  });

  it('refuses windows in the wrong order or already over', async () => {
    const order = await awaitingPayment();
    const base = planBody();
    const hourBefore = (iso) => new Date(Date.parse(iso) - 60 * 60 * 1000).toISOString();
    const cases = [
      // The pickup window ends before it starts.
      [{ pickup_window_end: hourBefore(base.pickup_window_start) }, ['pickup_window_end']],
      // Delivery starts before the crop can be collected.
      [{ delivery_window_start: hourBefore(base.pickup_window_start) }, ['delivery_window_start']],
      // The delivery window ends before it starts.
      [{ delivery_window_end: base.delivery_window_start }, ['delivery_window_end']],
      // Delivery ends before the pickup window ends.
      [
        {
          delivery_window_start: base.pickup_window_start,
          delivery_window_end: hourBefore(base.pickup_window_end),
        },
        ['delivery_window_end'],
      ],
      // The pickup is already over.
      [
        {
          pickup_window_start: '2026-01-01T08:00:00Z',
          pickup_window_end: '2026-01-01T10:00:00Z',
          delivery_window_start: '2026-01-01T09:00:00Z',
          delivery_window_end: '2026-01-01T12:00:00Z',
        },
        ['pickup_window_end'],
      ],
    ];
    for (const [overrides, fields] of cases) {
      const res = await putPlan(operator, order.id, { ...base, ...overrides });
      assert.equal(res.status, 422, JSON.stringify(overrides));
      assert.deepEqual(fieldsIn(res), fields, JSON.stringify(overrides));
    }
    assert.equal(await planOf(order.id), null);
  });
});

describe('FR-26c, FR-23a setting the plan', () => {
  it('prices an agreed order, writes a new snapshot and schedules it', async () => {
    const order = await awaitingPayment({ quantity: '20' });

    // FR-35d: the order waits for a plan, with what operations need to price it.
    const queued = await findInStage(operator, 'awaiting_plan', order.id);
    assert.ok(queued);
    assert.equal(queued.order_status, 'awaiting_payment');
    assert.equal(queued.delivery_plan, null);
    assert.equal(queued.quantity, '20.000');
    assert.equal(queued.subtotal, '1000.00');
    assert.equal(queued.origin.district_id, district);
    assert.equal(queued.origin.upazila_id, world.origin.id);
    assert.equal(queued.destination.district_id, world.destination.district_id);
    assert.equal(queued.route.base_fee, '120.00');
    assert.equal(queued.route.is_active, true);
    assert.ok(queued.payment_deadline_at);
    assert.equal(JSON.stringify(queued).includes('mobile_number'), false);

    const body = planBody({ delivery_charge: '150.00' });
    const res = await putPlan(operator, order.id, body);
    assert.equal(res.status, 200);
    const planned = res.body.payload;
    assert.equal(planned.id, order.id);
    assert.equal(planned.delivery_status, 'scheduled');
    assert.equal(planned.snapshot_version, 2);
    assert.equal(planned.delivery_charge, '150.00');
    assert.equal(planned.discount, '0.00');
    assert.equal(
      planned.total_payable,
      await money('$1::numeric + $2::numeric + 150', [planned.subtotal, planned.platform_charge]),
    );
    assert.equal(planned.delivery_plan.delivery_charge, '150.00');
    assert.equal(planned.delivery_plan.set_by, operator.id);
    assert.equal(
      new Date(planned.delivery_plan.pickup_window_start).getTime(),
      Date.parse(body.pickup_window_start),
    );

    // FR-21a: the old terms stay as version 1; the order points at version 2.
    const [first, second, ...more] = await snapshotsOf(order.id);
    assert.equal(more.length, 0);
    assert.equal(first.is_current, false);
    assert.equal(first.delivery_charge, null);
    assert.equal(second.is_current, true);
    assert.equal(second.delivery_charge, '150.00');
    assert.equal(second.promotion_id, null);
    assert.equal(second.subtotal, first.subtotal);
    assert.equal(second.created_by, operator.id);
    assert.equal((await orderRow(order.id)).snapshot_version, 2);

    assert.deepEqual(await deliveryHistoryOf(order.id), [
      {
        from_value: 'not_scheduled',
        to_value: 'scheduled',
        actor_type: 'user',
        actor_id: operator.id,
      },
    ]);
    const [audit] = await auditOf('order', order.id);
    assert.equal(audit.action, 'order.delivery_plan_set');
    assert.equal(audit.actor_id, operator.id);
    assert.equal(audit.old_values, null);
    assert.equal(audit.new_values.delivery_charge, '150.00');
    assert.equal(audit.new_values.total_payable, planned.total_payable);

    // FR-26d: the buyer hears the charge and delivery window, the farmer only the pickup window.
    const [buyerNotice] = await notificationsOf(world.buyer.id, 'order.delivery_plan_set', order.id);
    assert.equal(buyerNotice.params.delivery_charge, '150.00');
    assert.equal(buyerNotice.params.total_payable, planned.total_payable);
    assert.ok(buyerNotice.params.delivery_window_start);
    assert.equal(buyerNotice.params.pickup_window_start, undefined);
    const [farmerNotice] = await notificationsOf(
      world.farmer.id,
      'order.delivery_plan_set',
      order.id,
    );
    assert.ok(farmerNotice.params.pickup_window_start);
    assert.equal(farmerNotice.params.delivery_charge, undefined);
    assert.equal(farmerNotice.params.total_payable, undefined);

    // The buyer sees the delivery window, the farmer the pickup window (FR-26d).
    const buyerView = (await as(world.buyer, 'get', `/orders/${order.id}`)).body.payload;
    assert.equal(buyerView.delivery_charge, '150.00');
    assert.ok(buyerView.delivery_plan.delivery_window_start);
    assert.equal(buyerView.delivery_plan.pickup_window_start, undefined);
    const farmerView = (await as(world.farmer, 'get', `/orders/${order.id}`)).body.payload;
    assert.equal(farmerView.delivery_charge, undefined);
    assert.ok(farmerView.delivery_plan.pickup_window_start);
    assert.equal(farmerView.delivery_plan.delivery_window_start, undefined);

    // Planned orders leave the queue.
    assert.equal(await findInStage(operator, 'awaiting_plan', order.id), null);
  });

  it('replaces the plan with a newer version, keeping the old values in the audit', async () => {
    const order = await awaitingPayment();
    assert.equal((await putPlan(operator, order.id, planBody({ delivery_charge: '100.00' }))).status, 200);

    const res = await putPlan(logisticsAdmin, order.id, planBody({ delivery_charge: '80.50' }));
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.snapshot_version, 3);
    assert.equal(res.body.payload.delivery_charge, '80.50');
    assert.equal(res.body.payload.delivery_plan.set_by, logisticsAdmin.id);

    const snapshots = await snapshotsOf(order.id);
    assert.deepEqual(
      snapshots.map((row) => [row.version, row.is_current, row.delivery_charge]),
      [
        [1, false, null],
        [2, false, '100.00'],
        [3, true, '80.50'],
      ],
    );
    assert.equal((await planOf(order.id)).delivery_charge, '80.50');
    // Scheduling happens once.
    assert.equal((await deliveryHistoryOf(order.id)).length, 1);
    const audits = await auditOf('order', order.id);
    assert.deepEqual(
      audits.map((row) => row.action),
      ['order.delivery_plan_set', 'order.delivery_plan_update'],
    );
    assert.equal(audits[1].old_values.delivery_charge, '100.00');
    assert.equal(audits[1].new_values.delivery_charge, '80.50');
    const [updated] = await notificationsOf(
      world.buyer.id,
      'order.delivery_plan_updated',
      order.id,
    );
    assert.equal(updated.params.delivery_charge, '80.50');
  });

  it('accepts a free delivery', async () => {
    const order = await awaitingPayment();
    const res = await putPlan(operator, order.id, planBody({ delivery_charge: '0' }));
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.delivery_charge, '0.00');
  });

  it('plans an order that waits for its district total, without confirming it', async () => {
    await setThreshold(settingsAdmin, district, crop, '5000');
    const order = await newOrder();
    const accepted = await acceptAs(world.farmer, order.id, world.versions);
    assert.equal(accepted.body.payload.order_status, 'awaiting_aggregation');
    assert.ok(await findInStage(operator, 'awaiting_plan', order.id));

    const res = await putPlan(operator, order.id);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.order_status, 'awaiting_aggregation');
    assert.equal(res.body.payload.delivery_status, 'scheduled');
    assert.equal((await orderRow(order.id)).order_status, 'awaiting_aggregation');
  });

  it('returns 404 for an order that does not exist', async () => {
    const res = await putPlan(operator, randomUUID());
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'ORDER_NOT_FOUND');
  });
});

describe('FR-26c, FR-23f when a plan is refused', () => {
  it('waits until both sides agreed', async () => {
    const order = await newOrder();
    const res = await putPlan(operator, order.id);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'ORDER_NOT_PLANNABLE');
    assert.equal(await findInStage(operator, 'awaiting_plan', order.id), null);
    assert.equal(await planOf(order.id), null);
    assert.equal((await snapshotsOf(order.id)).length, 1);
  });

  it('refuses a closed order', async () => {
    const order = await awaitingPayment();
    assert.equal((await as(world.buyer, 'post', `/orders/${order.id}/cancel`).send({})).status, 200);
    const res = await putPlan(operator, order.id);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'ORDER_NOT_PLANNABLE');
  });

  it('refuses once the payment period has ended', async () => {
    const order = await awaitingPayment();
    await endPaymentPeriod(order.id);
    const res = await putPlan(operator, order.id);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'PAYMENT_PERIOD_ENDED');
    assert.equal(await findInStage(operator, 'awaiting_plan', order.id), null);
  });

  it('refuses while a payment is open, and once paid', async () => {
    const open = await awaitingPayment();
    await putPlan(operator, open.id, planBody({ delivery_charge: '100.00' }));
    await openPayment(open.id);
    const during = await putPlan(operator, open.id, planBody({ delivery_charge: '10.00' }));
    assert.equal(during.status, 409);
    assert.equal(during.body.code, 'PAYMENT_IN_PROGRESS');
    assert.equal((await planOf(open.id)).delivery_charge, '100.00');
    assert.equal((await snapshotsOf(open.id)).length, 2);

    const paid = await awaitingPayment();
    await putPlan(operator, paid.id);
    await setPaymentState(paid.id, { orderStatus: 'confirmed', paymentStatus: 'paid' });
    const after = await putPlan(operator, paid.id, planBody({ delivery_charge: '10.00' }));
    assert.equal(after.status, 409);
    assert.equal(after.body.code, 'ORDER_ALREADY_PAID');
  });
});

describe('FR-23c, decision 13 promotions', () => {
  it('fixes the best matching discount when the charge is set', async () => {
    const destination = world.destination.district_id;
    // Matching: 10% of 1000.00 is 100.00.
    const percent = await promotion({ kind: 'percent', value: '10', district_id: destination, crop_id: crop });
    // Matching but worth less.
    await promotion({ kind: 'fixed', value: '40.00', crop_id: crop });
    // Worth more, but for another district, another crop, or a larger order.
    await promotion({ kind: 'fixed', value: '500.00', district_id: district });
    await promotion({ kind: 'fixed', value: '500.00', crop_id: world.ids.other_crop_id });
    await promotion({ kind: 'fixed', value: '500.00', min_subtotal: '1000.01' });

    const order = await awaitingPayment({ quantity: '20' });
    const res = await putPlan(operator, order.id, planBody({ delivery_charge: '150.00' }));
    assert.equal(res.status, 200);
    const planned = res.body.payload;
    assert.equal(planned.subtotal, '1000.00');
    assert.equal(planned.discount, '100.00');
    assert.equal(
      planned.total_payable,
      await money('1000 + $1::numeric + 150 - 100', [planned.platform_charge]),
    );
    const current = (await snapshotsOf(order.id)).at(-1);
    assert.equal(current.promotion_id, percent.id);

    // The discount is fixed now: switching the promotion off later changes nothing (decision 13).
    await stopPromotions(promotions);
    const [row] = await snapshotsOf(order.id).then((rows) => rows.filter((s) => s.is_current));
    assert.equal(row.discount, '100.00');

    // A new plan after the promotion ended drops the discount.
    const replanned = await putPlan(operator, order.id, planBody({ delivery_charge: '150.00' }));
    assert.equal(replanned.body.payload.discount, '0.00');
    assert.equal((await snapshotsOf(order.id)).at(-1).promotion_id, null);
  });

  it('never discounts more than the subtotal', async () => {
    await promotion({ kind: 'fixed', value: '5000.00', crop_id: crop, district_id: world.destination.district_id });
    const order = await awaitingPayment({ quantity: '20' });
    const res = await putPlan(operator, order.id, planBody({ delivery_charge: '150.00' }));
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.discount, '1000.00');
    assert.equal(
      res.body.payload.total_payable,
      await money('$1::numeric + 150', [res.body.payload.platform_charge]),
    );
    await stopPromotions(promotions);
  });
});

describe('FR-35d, FR-27a paid orders awaiting assignment', () => {
  it('lists paid orders with no shipment, and only those', async () => {
    const paid = await awaitingPayment();
    await putPlan(operator, paid.id);
    assert.equal(await findInStage(operator, 'awaiting_assignment', paid.id), null);

    await setPaymentState(paid.id, { orderStatus: 'confirmed', paymentStatus: 'paid' });
    const queued = await findInStage(operator, 'awaiting_assignment', paid.id);
    assert.ok(queued);
    assert.equal(queued.payment_status, 'paid');
    assert.equal(queued.delivery_plan.delivery_charge, '150.00');
    assert.equal(queued.pickup_preparation, null);
    assert.equal(await findInStage(operator, 'awaiting_plan', paid.id), null);
  });
});

describe('SCHEMA_PLAN §6 concurrent plans', () => {
  it('applies two plans one after the other, leaving one current version', async () => {
    const order = await awaitingPayment();
    const [first, second] = await Promise.all([
      putPlan(operator, order.id, planBody({ delivery_charge: '100.00' })),
      putPlan(logisticsAdmin, order.id, planBody({ delivery_charge: '200.00' })),
    ]);
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.deepEqual(
      [first.body.payload.snapshot_version, second.body.payload.snapshot_version].sort(),
      [2, 3],
    );

    const snapshots = await snapshotsOf(order.id);
    assert.equal(snapshots.length, 3);
    const current = snapshots.filter((row) => row.is_current);
    assert.equal(current.length, 1);
    // The plan row and the current version agree on the charge.
    assert.equal((await planOf(order.id)).delivery_charge, current[0].delivery_charge);
    assert.equal((await deliveryHistoryOf(order.id)).length, 1);
  });
});
