// FR-16b, FR-16d, FR-17a to FR-17f, FR-18a, FR-20e: agreed orders count toward their district and
// crop total, wait for it, and are confirmed exactly once when it is reached.
//
// Orders, pools, reservations, history and acknowledgements stay on the database (see
// orderResponses.test.js). Each test starts and ends with no threshold and no open pool for the
// world's district and crop; thresholds are deleted, pools are closed.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import {
  act,
  addressOf,
  historyOf,
  listingStock,
  notificationsOf,
  orderBody,
  placeOrder,
  reservationsOf,
  setUpOrderParties,
} from './helpers/orders.js';
import {
  acceptAs,
  aggregationOf,
  openPoolOf,
  poolRow,
  resetAggregation,
  setThreshold,
  staffNotices,
} from './helpers/aggregation.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';

const cleanup = createCleanup();
const keep = createCleanup();

let world;
let admin;
let operator;
let district;
let crop;
const addresses = new Map();

const newOrder = (listing, quantity, buyer = world.buyer) =>
  placeOrder(buyer, orderBody(listing.id, addresses.get(buyer.id), { quantity }));

const accept = (orderId) => acceptAs(world.farmer, orderId, world.versions);

const threshold = (minKg) => setThreshold(admin, district, crop, minKg);

const toPayment = async (orderId) =>
  (await historyOf(orderId)).filter((row) => row.to_value === 'awaiting_payment');

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  district = world.origin.district_id;
  crop = world.ids.crop_id;
  addresses.set(world.buyer.id, world.buyerAddressId);
  addresses.set(world.otherBuyer.id, await addressOf(world.otherBuyer.id));
  admin = await createAdmin(['settings']);
  cleanup.track('aggregation_thresholds', 'set_by', admin.id);
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
});

beforeEach(async () => {
  await resetRateLimits();
  await resetAggregation(district, crop);
});

after(async () => {
  try {
    await resetAggregation(district, crop);
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-16d no threshold', () => {
  it('sends an accepted order straight to payment, outside any pool', async () => {
    const listing = await world.liveListing({ available_quantity: '100' });
    const order = await newOrder(listing, '20');
    assert.equal((await accept(order.id)).status, 200);

    const row = await aggregationOf(order.id);
    assert.equal(row.order_status, 'awaiting_payment');
    assert.equal(row.aggregation_pool_id, null);
    assert.equal(row.counted_kg, null);
    assert.equal(await openPoolOf(district, crop), null);
  });
});

describe('FR-17a, FR-17b, FR-17c, FR-17e, FR-20e counting and confirming', () => {
  it('holds orders until the total is reached, then confirms them all and tells operations', async () => {
    await threshold('50');
    const listing = await world.liveListing({ available_quantity: '200' });
    const first = await newOrder(listing, '20');
    const second = await newOrder(listing, '20', world.otherBuyer);

    // The first agreed order waits; its stock is held until its own deadline (FR-20e).
    const res = await accept(first.id);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.order_status, 'awaiting_aggregation');
    const waiting = await aggregationOf(first.id);
    assert.equal(waiting.counted_kg, '20.000');
    assert.equal(waiting.payment_deadline_at, null);
    assert.equal(waiting.confirmed_at, null);
    const [held] = await reservationsOf(first.id);
    assert.equal(held.status, 'active');
    assert.equal(held.expires_at.getTime(), waiting.aggregation_deadline_at.getTime());
    assert.equal(await listingStock(listing.id), '180.000');
    const pool = await poolRow(waiting.aggregation_pool_id);
    assert.equal(pool.status, 'collecting');
    assert.equal(pool.total_kg, '20.000');
    const [acceptedNotice] = await notificationsOf(world.buyer.id, 'order.accepted', first.id);
    assert.equal(acceptedNotice.params.order_status, 'awaiting_aggregation');
    assert.equal(acceptedNotice.params.payment_deadline_at, null);

    // 40 kg is still short of 50.
    assert.equal((await accept(second.id)).status, 200);
    assert.equal((await poolRow(pool.id)).total_kg, '40.000');
    assert.equal((await aggregationOf(second.id)).order_status, 'awaiting_aggregation');

    // The third order reaches the total: every counted order is confirmed (FR-17b).
    const third = await newOrder(listing, '15');
    const reaching = await accept(third.id);
    assert.equal(reaching.status, 200);
    assert.equal(reaching.body.payload.order_status, 'awaiting_payment');
    const reached = await poolRow(pool.id);
    assert.equal(reached.status, 'reached');
    assert.equal(reached.total_kg, '55.000');
    assert.ok(reached.reached_at);

    for (const order of [first, second, third]) {
      const row = await aggregationOf(order.id);
      assert.equal(row.order_status, 'awaiting_payment');
      assert.equal(row.aggregation_pool_id, pool.id);
      assert.ok(row.confirmed_at);
      assert.ok(row.payment_deadline_at);
      // After confirmation the hold lasts for the payment period (FR-20e).
      const [reservation] = await reservationsOf(order.id);
      assert.equal(reservation.expires_at.getTime(), row.payment_deadline_at.getTime());
      assert.equal((await toPayment(order.id)).length, 1);
    }
    const firstHistory = (await historyOf(first.id)).map((row) => [row.from_value, row.to_value]);
    assert.deepEqual(firstHistory.slice(-2), [
      ['requested', 'awaiting_aggregation'],
      ['awaiting_aggregation', 'awaiting_payment'],
    ]);
    const systemStep = (await historyOf(first.id)).at(-1);
    assert.equal(systemStep.actor_type, 'system');

    // Both parties of the earlier orders are told; the third order's buyer learns it from the
    // acceptance itself.
    for (const userId of [world.buyer.id, world.farmer.id]) {
      const [notice] = await notificationsOf(userId, 'order.aggregation_confirmed', first.id);
      assert.equal(notice.params.cause, 'threshold_reached');
    }
    assert.equal(
      (await notificationsOf(world.otherBuyer.id, 'order.aggregation_confirmed', second.id)).length,
      1,
    );
    assert.equal(
      (await notificationsOf(world.buyer.id, 'order.aggregation_confirmed', third.id)).length,
      0,
    );
    const [thirdAccepted] = await notificationsOf(world.buyer.id, 'order.accepted', third.id);
    assert.equal(thirdAccepted.params.order_status, 'awaiting_payment');
    assert.ok(thirdAccepted.params.payment_deadline_at);

    // FR-17c: operations hear once, with totals.
    const [reachedNotice, ...more] = await staffNotices(
      operator.id,
      'aggregation.threshold_reached',
      pool.id,
    );
    assert.equal(more.length, 0);
    assert.equal(reachedNotice.params.total_kg, '55.000');
    assert.equal(reachedNotice.params.threshold_kg, '50.000');
    assert.equal(reachedNotice.params.confirmed_order_count, 3);

    // FR-17e: an order agreed after the total was reached is confirmed at once, and counts.
    const late = await newOrder(listing, '10');
    const lateRes = await accept(late.id);
    assert.equal(lateRes.body.payload.order_status, 'awaiting_payment');
    const lateRow = await aggregationOf(late.id);
    assert.equal(lateRow.aggregation_pool_id, pool.id);
    assert.equal(lateRow.counted_kg, '10.000');
    assert.equal((await poolRow(pool.id)).total_kg, '65.000');
    assert.deepEqual(
      (await historyOf(late.id)).map((row) => row.to_value),
      ['requested', 'awaiting_payment'],
    );
    assert.equal(
      (await staffNotices(operator.id, 'aggregation.threshold_reached', pool.id)).length,
      1,
    );
  });

  it('counts in kg, converting the listing’s unit (FR-16b)', async () => {
    await threshold('1000');
    const listing = await world.liveListing({
      unit_id: world.ids.other_unit_id,
      available_quantity: '50',
      min_purchase_quantity: '1',
    });
    const order = await newOrder(listing, '2');
    assert.equal((await accept(order.id)).status, 200);
    const row = await aggregationOf(order.id);
    assert.equal(row.counted_kg, row.quantity_kg);
    assert.equal(row.counted_kg, '74.648');
    assert.equal((await poolRow(row.aggregation_pool_id)).total_kg, '74.648');
  });

  it('counts an order once its changes are confirmed (FR-17a, FR-20d)', async () => {
    await threshold('100');
    const listing = await world.liveListing({ available_quantity: '100' });
    const order = await newOrder(listing, '20');
    const proposed = await act(world.farmer, order.id, 'propose-changes', {
      quantity: '30',
      policy_versions: world.versions,
    });
    assert.equal(proposed.status, 200);
    // Not counted while the buyer has not confirmed.
    assert.equal(await openPoolOf(district, crop), null);

    const confirmed = await act(world.buyer, order.id, 'confirm-changes', {
      proposal_id: proposed.body.payload.pending_change.id,
    });
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.body.payload.order_status, 'awaiting_aggregation');
    const row = await aggregationOf(order.id);
    assert.equal(row.counted_kg, '30.000');
    assert.equal((await poolRow(row.aggregation_pool_id)).total_kg, '30.000');
    const [notice] = await notificationsOf(world.farmer.id, 'order.changes_confirmed', order.id);
    assert.equal(notice.params.order_status, 'awaiting_aggregation');
  });

  it('rolls everything back when the stock ran out (FR-20f)', async () => {
    await threshold('100');
    const listing = await world.liveListing({ available_quantity: '20' });
    const first = await newOrder(listing, '20');
    const second = await newOrder(listing, '20');
    assert.equal((await accept(first.id)).status, 200);

    const res = await accept(second.id);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'STOCK_UNAVAILABLE');
    const row = await aggregationOf(second.id);
    assert.equal(row.order_status, 'requested');
    assert.equal(row.aggregation_pool_id, null);
    assert.equal((await poolRow((await aggregationOf(first.id)).aggregation_pool_id)).total_kg, '20.000');
  });
});

describe('FR-17d parallel accepts', () => {
  it('confirms each order exactly once and reaches the pool once', async () => {
    await threshold('30');
    const listing = await world.liveListing({ available_quantity: '200' });
    const orders = [];
    for (let index = 0; index < 5; index += 1) {
      orders.push(await newOrder(listing, '10', index % 2 ? world.otherBuyer : world.buyer));
    }

    const results = await Promise.all(orders.map((order) => accept(order.id)));
    assert.deepEqual(
      results.map((res) => res.status),
      orders.map(() => 200),
    );

    const pool = await openPoolOf(district, crop);
    assert.equal(pool.status, 'reached');
    assert.equal(pool.total_kg, '50.000');
    for (const order of orders) {
      const row = await aggregationOf(order.id);
      assert.equal(row.order_status, 'awaiting_payment');
      assert.equal(row.aggregation_pool_id, pool.id);
      assert.equal((await toPayment(order.id)).length, 1);
      assert.equal((await reservationsOf(order.id)).length, 1);
    }
    assert.equal(await listingStock(listing.id), '150.000');
    assert.equal(
      (await staffNotices(operator.id, 'aggregation.threshold_reached', pool.id)).length,
      1,
    );
  });

  it('counts an order once when it is accepted twice at once', async () => {
    await threshold('100');
    const listing = await world.liveListing({ available_quantity: '100' });
    const order = await newOrder(listing, '20');
    const results = await Promise.all([accept(order.id), accept(order.id)]);
    assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
    const row = await aggregationOf(order.id);
    assert.equal((await poolRow(row.aggregation_pool_id)).total_kg, '20.000');
  });
});

describe('FR-16c threshold changes apply to orders not yet confirmed', () => {
  it('confirms the waiting orders when the threshold is lowered to the total', async () => {
    await threshold('100');
    const listing = await world.liveListing({ available_quantity: '100' });
    const order = await newOrder(listing, '40');
    await accept(order.id);
    const poolId = (await aggregationOf(order.id)).aggregation_pool_id;

    // Raising it changes nothing yet.
    const raised = await threshold('150');
    assert.equal(raised.confirmed_order_count, 0);
    assert.equal((await aggregationOf(order.id)).order_status, 'awaiting_aggregation');

    const lowered = await threshold('40');
    assert.equal(lowered.confirmed_order_count, 1);
    assert.equal((await aggregationOf(order.id)).order_status, 'awaiting_payment');
    assert.equal((await poolRow(poolId)).status, 'reached');
    assert.equal((await staffNotices(operator.id, 'aggregation.threshold_reached', poolId)).length, 1);
    const [notice] = await notificationsOf(world.buyer.id, 'order.aggregation_confirmed', order.id);
    assert.equal(notice.params.cause, 'threshold_reached');
  });

  it('confirms the waiting orders and closes the pool when the threshold is removed (FR-16d)', async () => {
    const set = await threshold('100');
    const listing = await world.liveListing({ available_quantity: '100' });
    const order = await newOrder(listing, '40');
    await accept(order.id);
    const poolId = (await aggregationOf(order.id)).aggregation_pool_id;

    const res = await as(
      admin,
      'post',
      `/admin/aggregation-thresholds/${set.threshold.id}/deactivate`,
    ).send({ reason: 'test_no longer needed' });
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.confirmed_order_count, 1);
    assert.equal(res.body.payload.closed_pool_id, poolId);
    assert.equal(res.body.payload.threshold.is_active, false);

    const row = await aggregationOf(order.id);
    assert.equal(row.order_status, 'awaiting_payment');
    assert.ok(row.payment_deadline_at);
    const pool = await poolRow(poolId);
    assert.equal(pool.status, 'closed');
    assert.equal(pool.closed_by, admin.id);
    const [notice] = await notificationsOf(world.buyer.id, 'order.aggregation_confirmed', order.id);
    assert.equal(notice.params.cause, 'threshold_removed');
    // Not reached, so operations are not told it was.
    assert.equal((await staffNotices(operator.id, 'aggregation.threshold_reached', poolId)).length, 0);

    // New orders no longer pool.
    const next = await newOrder(listing, '10');
    await accept(next.id);
    assert.equal((await aggregationOf(next.id)).aggregation_pool_id, null);
  });
});

describe('FR-17f, FR-20g cancelling a pooled order', () => {
  it('takes a waiting order out of the total and releases its stock', async () => {
    await threshold('100');
    const listing = await world.liveListing({ available_quantity: '100' });
    const order = await newOrder(listing, '30');
    await accept(order.id);
    const poolId = (await aggregationOf(order.id)).aggregation_pool_id;

    const res = await act(world.buyer, order.id, 'cancel');
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.order_status, 'cancelled');
    assert.equal((await poolRow(poolId)).total_kg, '0.000');
    assert.equal(await listingStock(listing.id), '100.000');
    const [reservation] = await reservationsOf(order.id);
    assert.equal(reservation.status, 'released');
    // Not yet reached: nothing for operations.
    assert.equal((await staffNotices(operator.id, 'aggregation.pool_reduced', poolId)).length, 0);
  });

  it('keeps the other confirmed orders and tells operations of the lower total', async () => {
    await threshold('40');
    const listing = await world.liveListing({ available_quantity: '100' });
    const kept = await newOrder(listing, '20');
    const dropped = await newOrder(listing, '20', world.otherBuyer);
    await accept(kept.id);
    await accept(dropped.id);
    const poolId = (await aggregationOf(kept.id)).aggregation_pool_id;
    assert.equal((await poolRow(poolId)).status, 'reached');

    const res = await act(world.otherBuyer, dropped.id, 'cancel');
    assert.equal(res.status, 200);
    assert.equal((await aggregationOf(kept.id)).order_status, 'awaiting_payment');
    const pool = await poolRow(poolId);
    assert.equal(pool.status, 'reached');
    assert.equal(pool.total_kg, '20.000');
    const [notice] = await staffNotices(operator.id, 'aggregation.pool_reduced', poolId);
    assert.equal(notice.params.total_kg, '20.000');
    assert.equal(notice.params.order_id, dropped.id);
  });

  it('takes the order out when staff cancel it too (FR-2f)', async () => {
    await threshold('100');
    const staff = await createAdmin(['user_management']);
    const listing = await world.liveListing({ available_quantity: '100' });
    const order = await newOrder(listing, '25');
    await accept(order.id);
    const poolId = (await aggregationOf(order.id)).aggregation_pool_id;

    await query("UPDATE users SET account_status = 'suspended' WHERE id = $1", [world.buyer.id]);
    try {
      const res = await as(staff, 'post', `/admin/orders/${order.id}/cancel`).send({
        reason: 'test_suspended buyer',
      });
      assert.equal(res.status, 200);
    } finally {
      await query("UPDATE users SET account_status = 'active' WHERE id = $1", [world.buyer.id]);
    }
    assert.equal((await poolRow(poolId)).total_kg, '0.000');
  });
});

describe('FR-18a progress', () => {
  it('shows a buyer the totals on the listing, and nothing to other roles', async () => {
    const listing = await world.liveListing({ available_quantity: '100' });
    const path = `/listings/${listing.id}/aggregation`;

    const none = await as(world.buyer, 'get', path);
    assert.equal(none.status, 200);
    assert.equal(none.body.payload.applies, false);
    assert.equal(none.body.payload.total_kg, null);

    await threshold('500');
    const empty = await as(world.buyer, 'get', path);
    assert.equal(empty.body.payload.applies, true);
    assert.equal(empty.body.payload.threshold_kg, '500.000');
    assert.equal(empty.body.payload.total_kg, '0.000');
    assert.equal(empty.body.payload.remaining_kg, '500.000');
    assert.equal(empty.body.payload.status, 'collecting');

    const order = await newOrder(listing, '45');
    await accept(order.id);
    const progress = await as(world.otherBuyer, 'get', path);
    assert.equal(progress.status, 200);
    assert.deepEqual(
      {
        total_kg: progress.body.payload.total_kg,
        remaining_kg: progress.body.payload.remaining_kg,
        district_id: progress.body.payload.district_id,
        crop_id: progress.body.payload.crop_id,
      },
      { total_kg: '45.000', remaining_kg: '455.000', district_id: district, crop_id: crop },
    );
    assert.ok(progress.body.payload.deadline_at);
    // Totals only: nothing about the orders or buyers behind them.
    assert.equal(JSON.stringify(progress.body.payload).includes(world.buyer.id), false);
    assert.equal(JSON.stringify(progress.body.payload).includes(order.id), false);

    assert.equal((await as(world.farmer, 'get', path)).status, 403);
    const unknown = await as(world.buyer, 'get', '/listings/00000000-0000-4000-8000-000000000000/aggregation');
    assert.equal(unknown.status, 404);
    assert.equal((await as(world.buyer, 'get', '/listings/not-an-id/aggregation')).status, 422);
  });

  it('shows the buyer their own order’s progress, and nobody else', async () => {
    await threshold('100');
    const listing = await world.liveListing({ available_quantity: '100' });
    const order = await newOrder(listing, '25');
    const path = `/orders/${order.id}/aggregation`;

    // Before it is agreed, the buyer sees the total it would join.
    const before = await as(world.buyer, 'get', path);
    assert.equal(before.status, 200);
    assert.equal(before.body.payload.applies, true);
    assert.equal(before.body.payload.is_counted, false);
    assert.equal(before.body.payload.total_kg, '0.000');

    await accept(order.id);
    const res = await as(world.buyer, 'get', path);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.is_counted, true);
    assert.equal(res.body.payload.counted_kg, '25.000');
    assert.equal(res.body.payload.total_kg, '25.000');
    assert.equal(res.body.payload.threshold_kg, '100.000');
    assert.equal(res.body.payload.pool_status, 'collecting');
    assert.ok(res.body.payload.aggregation_deadline_at);
    assert.equal(res.body.payload.shortfall.can_choose, false);
    assert.equal(res.body.payload.shortfall.deadline_passed, false);

    // Another buyer, and even the order's farmer, get 404 (Buyer (own)).
    assert.equal((await as(world.otherBuyer, 'get', path)).status, 404);
    assert.equal((await as(world.farmer, 'get', path)).status, 404);
    assert.equal((await as(world.buyer, 'get', '/orders/nope/aggregation')).status, 422);
  });
});
