// FR-23a to FR-23d, FR-28g, FR-26d, FR-39b, FR-40g: the buyer's checkout. Payment is enabled only
// when every condition of FR-23a holds, and the breakdown comes from the current snapshot.
//
// Orders and what they reference stay on the database (see orderResponses.test.js); promotions are
// switched off and accounts retired.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, createCleanup } from './helpers/index.js';
import { as } from './helpers/data.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { act, orderBody, placeOrder, setUpOrderParties } from './helpers/orders.js';
import { acceptAs, resetAggregation, setThreshold } from './helpers/aggregation.js';
import {
  createPromotion,
  endPaymentPeriod,
  getCheckout,
  money,
  openPayment,
  planBody,
  putPlan,
  setPaymentState,
  stopPromotions,
} from './helpers/delivery.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';

const cleanup = createCleanup();
const keep = createCleanup();
const promotions = [];

let world;
let listing;
let operator;
let settingsAdmin;
let district;
let crop;

const newOrder = (overrides = {}) =>
  placeOrder(world.buyer, orderBody(listing.id, world.buyerAddressId, overrides));

const accept = async (orderId) => {
  const res = await acceptAs(world.farmer, orderId, world.versions);
  assert.equal(res.status, 200);
  return res.body.payload;
};

const plan = async (orderId, overrides) => {
  const res = await putPlan(operator, orderId, planBody(overrides));
  assert.equal(res.status, 200);
  return res.body.payload;
};

const codes = (res) => res.body.payload.blocked_reasons.map((reason) => reason.code);

const line = (res, code) => res.body.payload.lines.find((item) => item.code === code);

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  district = world.origin.district_id;
  crop = world.ids.crop_id;
  listing = await world.liveListing({ available_quantity: '1000' });
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  settingsAdmin = await createAdmin(['settings']);
  cleanup.track('aggregation_thresholds', 'set_by', settingsAdmin.id);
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

describe('FR-40g who may see a checkout', () => {
  it("shows it to the order's buyer only", async () => {
    const order = await newOrder();
    assert.equal((await getCheckout(world.buyer, order.id)).status, 200);
    for (const user of [world.farmer, world.otherBuyer, world.otherFarmer, operator]) {
      const res = await getCheckout(user, order.id);
      assert.equal(res.status, 404);
      assert.equal(res.body.code, 'ORDER_NOT_FOUND');
    }
    assert.equal((await getCheckout(world.buyer, randomUUID())).status, 404);
    const bad = await getCheckout(world.buyer, 'not-an-id');
    assert.equal(bad.status, 422);
    assert.equal(bad.body.code, 'VALIDATION_FAILED');
  });
});

describe('FR-23a payment is blocked until every condition holds', () => {
  it('lists every missing condition along the way', async () => {
    const order = await newOrder({ quantity: '20' });

    // Requested: the farmer has not answered and nothing is priced.
    const requested = await getCheckout(world.buyer, order.id);
    assert.equal(requested.body.payload.enabled, false);
    assert.deepEqual(codes(requested), ['AWAITING_FARMER_RESPONSE', 'DELIVERY_PLAN_PENDING']);
    assert.equal(requested.body.payload.total_payable, null);
    assert.equal(line(requested, 'delivery_charge').amount, null);
    // A step this order is not at yet cannot be planned either.
    assert.equal((await putPlan(operator, order.id)).status, 409);

    // Agreed and waiting for payment, but with no charge or schedule (FR-26c).
    await accept(order.id);
    const unplanned = await getCheckout(world.buyer, order.id);
    assert.deepEqual(codes(unplanned), ['DELIVERY_PLAN_PENDING']);
    assert.equal(unplanned.body.payload.enabled, false);
    assert.ok(unplanned.body.payload.payment_deadline_at);

    // Every condition holds.
    await plan(order.id, { delivery_charge: '150.00' });
    const ready = await getCheckout(world.buyer, order.id);
    assert.equal(ready.status, 200);
    assert.equal(ready.body.payload.enabled, true);
    assert.deepEqual(ready.body.payload.blocked_reasons, []);
    assert.equal(ready.body.payload.snapshot_version, 2);

    // The payment period ends (the expiry job has not run yet).
    await endPaymentPeriod(order.id);
    const late = await getCheckout(world.buyer, order.id);
    assert.equal(late.body.payload.enabled, false);
    assert.deepEqual(codes(late), ['PAYMENT_PERIOD_ENDED']);
  });

  it('waits for confirmed changes', async () => {
    const order = await newOrder({ quantity: '20' });
    const res = await act(world.farmer, order.id, 'propose-changes', {
      unit_price: '45.00',
      policy_versions: world.versions,
    });
    assert.equal(res.status, 200);
    const checkout = await getCheckout(world.buyer, order.id);
    assert.deepEqual(codes(checkout), ['CHANGES_AWAITING_CONFIRMATION', 'DELIVERY_PLAN_PENDING']);
  });

  it('waits for the district total even with a plan, then opens (FR-17b)', async () => {
    await setThreshold(settingsAdmin, district, crop, '5000');
    const order = await newOrder({ quantity: '20' });
    assert.equal((await accept(order.id)).order_status, 'awaiting_aggregation');
    await plan(order.id);

    const waiting = await getCheckout(world.buyer, order.id);
    assert.equal(waiting.body.payload.enabled, false);
    assert.deepEqual(codes(waiting), ['AGGREGATION_THRESHOLD_NOT_REACHED']);

    // A lower threshold confirms the waiting orders (FR-16c), and payment opens.
    await setThreshold(settingsAdmin, district, crop, '10');
    const confirmed = await getCheckout(world.buyer, order.id);
    assert.equal(confirmed.body.payload.order_status, 'awaiting_payment');
    assert.equal(confirmed.body.payload.enabled, true);
  });

  it('is closed for a paid order and for a cancelled one', async () => {
    const paid = await newOrder();
    await accept(paid.id);
    await plan(paid.id);
    await setPaymentState(paid.id, { orderStatus: 'confirmed', paymentStatus: 'paid' });
    const afterPaying = await getCheckout(world.buyer, paid.id);
    assert.equal(afterPaying.body.payload.enabled, false);
    assert.deepEqual(codes(afterPaying), ['ALREADY_PAID']);

    const cancelled = await newOrder();
    assert.equal((await act(world.buyer, cancelled.id, 'cancel')).status, 200);
    const closed = await getCheckout(world.buyer, cancelled.id);
    assert.deepEqual(codes(closed), ['ORDER_CLOSED']);
  });

  it('reports an open payment without blocking a check of it (FR-24c)', async () => {
    const order = await newOrder();
    await accept(order.id);
    await plan(order.id);
    assert.equal((await getCheckout(world.buyer, order.id)).body.payload.payment_in_progress, false);
    await openPayment(order.id);
    const res = await getCheckout(world.buyer, order.id);
    assert.equal(res.body.payload.payment_in_progress, true);
    assert.equal(res.body.payload.enabled, true);
  });
});

describe('FR-23b, FR-23c, FR-39b the breakdown', () => {
  it('shows subtotal, delivery, platform charge and total in BDT, with no discount line', async () => {
    const order = await newOrder({ quantity: '20' });
    await accept(order.id);
    await plan(order.id, { delivery_charge: '150.00' });

    const res = await getCheckout(world.buyer, order.id);
    const payload = res.body.payload;
    assert.equal(payload.currency, 'BDT');
    assert.deepEqual(
      payload.lines.map((item) => item.code),
      ['subtotal', 'delivery_charge', 'platform_charge'],
    );
    assert.equal(line(res, 'subtotal').amount, '1000.00');
    assert.equal(line(res, 'delivery_charge').amount, '150.00');
    const platform = line(res, 'platform_charge').amount;
    assert.equal(payload.total_payable, await money('1150 + $1::numeric', [platform]));
    // Money stays text end to end, never a JS float.
    for (const item of payload.lines) {
      assert.equal(typeof item.amount, 'string');
    }
    assert.equal(payload.item.quantity, '20.000');
    assert.equal(payload.item.unit_price, '50.00');
    // FR-26d: the buyer's address and delivery window, never the farmer's pickup window.
    assert.equal(payload.delivery.address.address_id, world.buyerAddressId);
    assert.ok(payload.delivery.delivery_window_start);
    assert.equal(JSON.stringify(payload).includes('pickup_window'), false);
    // The buyer is not shown the farmer's commission.
    assert.equal(JSON.stringify(payload).includes('commission'), false);
  });

  it('adds a discount line only when a promotion applied (decision 13)', async () => {
    const row = await createPromotion(settingsAdmin.id, {
      kind: 'percent',
      value: '10',
      district_id: world.destination.district_id,
      crop_id: crop,
    });
    promotions.push(row.id);
    const order = await newOrder({ quantity: '20' });
    await accept(order.id);
    await plan(order.id, { delivery_charge: '150.00' });
    await stopPromotions(promotions);

    const res = await getCheckout(world.buyer, order.id);
    const discount = line(res, 'discount');
    assert.equal(discount.amount, '100.00');
    assert.equal(discount.promotion.id, row.id);
    assert.equal(discount.promotion.name, row.name);
    const platform = line(res, 'platform_charge').amount;
    assert.equal(res.body.payload.total_payable, await money('1050 + $1::numeric', [platform]));
  });
});

describe('FR-23d, FR-28g the policies the buyer confirms', () => {
  it('shows the cancellation and adjustment policies the order is under', async () => {
    const order = await newOrder();
    const { policies } = (await getCheckout(world.buyer, order.id)).body.payload;
    assert.deepEqual(Object.keys(policies).sort(), ['adjustment', 'cancellation']);
    for (const kind of ['cancellation', 'adjustment']) {
      assert.equal(policies[kind].version, world.versions[kind]);
      assert.equal(policies[kind].body_en, `test_${kind} policy`);
      assert.ok(policies[kind].body_bn);
    }
  });
});
