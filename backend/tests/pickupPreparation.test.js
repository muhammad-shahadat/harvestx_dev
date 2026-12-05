// Step 18, part A. FR-1f, FR-14f, FR-27c to FR-27e, FR-40g, decision 19: the farmer's pickup
// preparation, Ready for Pickup, and the contact numbers operations may see.
//
// Orders, payments, history and the rows they reference stay on the database; accounts are
// retired. No real provider is called (setupEnv.js).
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { fieldsIn } from './helpers/admin.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { act, notificationsOf, orderBody, placeOrder, setUpOrderParties } from './helpers/orders.js';
import { deliveryHistoryOf } from './helpers/delivery.js';
import { readyOrder, setListingStock } from './helpers/payments.js';
import { paidOrder } from './helpers/refunds.js';
import {
  askToCancel,
  cancelAfterPayment,
  deliveryState,
  markPickedUp,
  createPartner,
  plannedRun,
} from './helpers/shipments.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { resetFakeGateway } from '../src/services/fakePaymentGateway.js';

const cleanup = createCleanup();
const keep = createCleanup();

let world;
let listing;
let operator;
let refundsAdmin;
let otherStaff;

const HOUR = 60 * 60 * 1000;
const inHours = (hours) => new Date(Date.now() + hours * HOUR).toISOString();

const body = (overrides = {}) => ({
  pickup_location: 'test_north field, call 01712345678',
  pickup_window_start: inHours(24),
  pickup_window_end: inHours(28),
  packaging_details: 'test_jute sacks\n50 kg each',
  package_count: 4,
  ...overrides,
});

const put = (user, orderId, payload = body()) =>
  as(user, 'put', `/orders/${orderId}/pickup-preparation`).send(payload);
const get = (user, orderId) => as(user, 'get', `/orders/${orderId}/pickup-preparation`);
const ready = (user, orderId) => act(user, orderId, 'ready-for-pickup');
const paid = async () => (await paidOrder(world, listing, operator)).order;

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  listing = await world.liveListing({ available_quantity: '1000' });
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  refundsAdmin = await createAdmin(['refunds']);
  otherStaff = await createAdmin(['reports']);
});

beforeEach(async () => {
  await resetRateLimits();
  resetFakeGateway();
  await setListingStock(listing.id, '1000');
});

after(async () => {
  try {
    resetFakeGateway();
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-27c, FR-27d pickup preparation', () => {
  it('needs a login and validates every field', async () => {
    const anonymous = await api().put(`/api/v1/orders/${randomUUID()}/pickup-preparation`);
    assert.equal(anonymous.status, 401);

    const empty = await put(world.farmer, randomUUID(), {});
    assert.equal(empty.status, 422);
    assert.deepEqual(fieldsIn(empty), [
      'package_count',
      'packaging_details',
      'pickup_location',
      'pickup_window_end',
      'pickup_window_start',
    ]);
    const wrong = [
      [{ pickup_window_end: inHours(23) }, 'pickup_window_end'],
      [{ pickup_window_start: inHours(-5), pickup_window_end: inHours(-1) }, 'pickup_window_end'],
      [{ pickup_window_start: '2090-01-01T10:00:00' }, 'pickup_window_start'],
      [{ package_count: 0 }, 'package_count'],
      [{ package_count: 1.5 }, 'package_count'],
      [{ pickup_location: 'x'.repeat(301) }, 'pickup_location'],
    ];
    for (const [overrides, field] of wrong) {
      const res = await put(world.farmer, randomUUID(), body(overrides));
      assert.equal(res.status, 422, JSON.stringify(overrides));
      assert.deepEqual(fieldsIn(res), [field]);
    }
  });

  it('is saved by the order’s farmer, unmasked, and replaced by a second call', async () => {
    const order = await paid();
    const missing = await get(world.farmer, order.id);
    assert.equal(missing.status, 404);
    assert.equal(missing.body.code, 'PICKUP_PREPARATION_NOT_FOUND');

    const saved = await put(world.farmer, order.id);
    assert.equal(saved.status, 200);
    // FR-14f: structured pickup fields keep their contact details.
    assert.equal(saved.body.payload.pickup_location, 'test_north field, call 01712345678');
    assert.equal(saved.body.payload.package_count, 4);
    assert.equal(saved.body.payload.ready_at, null);

    const changed = await put(world.farmer, order.id, body({ package_count: 6 }));
    assert.equal(changed.body.payload.package_count, 6);
    assert.equal((await get(world.farmer, order.id)).body.payload.package_count, 6);
    assert.equal((await get(operator, order.id)).body.payload.package_count, 6);
  });

  it('is hidden from everyone else', async () => {
    const order = await paid();
    assert.equal((await put(world.farmer, order.id)).status, 200);
    for (const user of [world.otherFarmer, world.buyer, world.otherBuyer, otherStaff]) {
      const read = await get(user, order.id);
      assert.equal(read.status, 404);
      assert.equal(read.body.code, 'ORDER_NOT_FOUND');
      assert.equal((await put(user, order.id)).status, 404);
      assert.equal((await ready(user, order.id)).status, 404);
    }
    // Staff read it; only the farmer writes it.
    assert.equal((await put(operator, order.id)).status, 404);
    assert.equal((await ready(operator, order.id)).status, 404);
    assert.equal((await get(operator, randomUUID())).status, 404);
  });

  it('waits until the order is agreed and closes once collected', async () => {
    const requested = await placeOrder(world.buyer, orderBody(listing.id, world.buyerAddressId));
    const early = await put(world.farmer, requested.id);
    assert.equal(early.status, 409);
    assert.equal(early.body.code, 'ORDER_NOT_PREPARABLE');

    const order = await paid();
    await put(world.farmer, order.id);
    await plannedRun(world, operator, await createPartner(operator), [order.id]);
    await markPickedUp(order.id);
    const late = await put(world.farmer, order.id);
    assert.equal(late.status, 409);
    assert.equal(late.body.code, 'ALREADY_PICKED_UP');
    assert.equal((await ready(world.farmer, order.id)).body.code, 'ALREADY_PICKED_UP');
  });
});

describe('FR-27e Ready for Pickup', () => {
  it('is refused until the order is paid', async () => {
    const order = await readyOrder(world, listing, operator);
    assert.equal((await put(world.farmer, order.id)).status, 200);
    const res = await ready(world.farmer, order.id);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'ORDER_NOT_PAID');
    assert.equal((await deliveryState(order.id)).delivery_status, 'scheduled');
  });

  it('needs the preparation, is recorded once and tells the buyer and operations', async () => {
    const order = await paid();
    const bare = await ready(world.farmer, order.id);
    assert.equal(bare.status, 409);
    assert.equal(bare.body.code, 'PICKUP_PREPARATION_MISSING');
    await put(world.farmer, order.id);

    const answers = await Promise.all([ready(world.farmer, order.id), ready(world.farmer, order.id)]);
    assert.deepEqual(answers.map((res) => res.status).sort(), [200, 409]);
    const done = answers.find((res) => res.status === 200);
    assert.notEqual(done.body.payload.ready_at, null);

    assert.equal((await deliveryState(order.id)).delivery_status, 'ready_for_pickup');
    const history = await deliveryHistoryOf(order.id);
    assert.deepEqual(history.at(-1), {
      from_value: 'scheduled',
      to_value: 'ready_for_pickup',
      actor_type: 'user',
      actor_id: world.farmer.id,
    });
    assert.equal(history.filter((row) => row.to_value === 'ready_for_pickup').length, 1);
    for (const user of [world.buyer, operator]) {
      const notices = await notificationsOf(user.id, 'order.ready_for_pickup', order.id);
      assert.equal(notices.length, 1);
    }
  });

  it('stays open to a farmer whose verification was withdrawn (decision 19)', async () => {
    const order = await paid();
    await query(`UPDATE users SET role = 'general_user' WHERE id = $1`, [world.farmer.id]);
    try {
      assert.equal((await put(world.farmer, order.id)).status, 200);
      assert.equal((await get(world.farmer, order.id)).status, 200);
      assert.equal((await ready(world.farmer, order.id)).status, 200);
    } finally {
      await query(`UPDATE users SET role = 'farmer' WHERE id = $1`, [world.farmer.id]);
    }
  });

  it('is refused for a cancelled order and one waiting for a decision (FR-22c)', async () => {
    const order = await paid();
    await put(world.farmer, order.id);
    const pending = await paid();
    await put(world.farmer, pending.id);
    await askToCancel(world, pending.id);
    const held = await ready(world.farmer, pending.id);
    assert.equal(held.status, 409);
    assert.equal(held.body.code, 'ORDER_CANCELLATION_PENDING');

    await cancelAfterPayment(world, refundsAdmin, order.id);
    const gone = await ready(world.farmer, order.id);
    assert.equal(gone.status, 409);
    assert.equal(gone.body.code, 'ORDER_CANCELLED');
    assert.equal((await put(world.farmer, order.id)).body.code, 'ORDER_NOT_PREPARABLE');
  });
});

describe('FR-1f contact numbers for operations', () => {
  const contacts = (user, orderId) => as(user, 'get', `/logistics/orders/${orderId}/contacts`);

  it('shows both numbers to logistics staff only', async () => {
    const order = await paid();
    await query(`UPDATE users SET mobile_number = '01811111111' WHERE id = $1`, [world.buyer.id]);
    await query(`UPDATE users SET mobile_number = '01922222222' WHERE id = $1`, [world.farmer.id]);

    const res = await contacts(operator, order.id);
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.body.payload.buyer.mobile_number, '01811111111');
    assert.equal(res.body.payload.buyer.business_mobile, '01700000000');
    assert.equal(res.body.payload.farmer.mobile_number, '01922222222');
    assert.equal(res.body.payload.order_number, order.order_number);

    for (const user of [world.buyer, world.farmer, otherStaff]) {
      assert.equal((await contacts(user, order.id)).status, 403);
    }
    assert.equal((await contacts(operator, randomUUID())).status, 404);
    assert.equal((await contacts(operator, 'abc')).status, 422);
  });
});
