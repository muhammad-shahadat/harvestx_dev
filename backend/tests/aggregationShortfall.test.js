// FR-18b, FR-18c, FR-20e, FR-20g: after the aggregation deadline the buyer is asked to wait or
// cancel. The job prompts each buyer once and ends orders whose wait or answer period is over; it
// is safe to run twice, one run after another or two at once (SCHEMA_PLAN §5).
//
// Deadlines are moved into the past directly. The job may also touch leftovers of other runs on the
// shared database; assertions look only at this file's own orders. Orders and pools stay.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { createAdmin, retireTestAccounts } from './helpers/staff.js';
import {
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
  passDeadline,
  poolRow,
  resetAggregation,
  setThreshold,
  shortfallChoice,
} from './helpers/aggregation.js';
import { runAggregationShortfallJob } from '../src/jobs/aggregationShortfallJob.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';

const cleanup = createCleanup();
const keep = createCleanup();

// Longer than the seeded waiting period (48 hours), so the answer period has ended.
const PAST_ANSWER_PERIOD = 49;

let world;
let admin;
let district;
let crop;
let otherBuyerAddressId;

// A waiting order of `quantity` kg, in a pool with a threshold far above it.
const waitingOrder = async (quantity = '20', buyer = world.buyer) => {
  const listing = await world.liveListing({ available_quantity: '100' });
  const addressId = buyer === world.buyer ? world.buyerAddressId : otherBuyerAddressId;
  const order = await placeOrder(buyer, orderBody(listing.id, addressId, { quantity }));
  assert.equal((await acceptAs(world.farmer, order.id, world.versions)).status, 200);
  const row = await aggregationOf(order.id);
  assert.equal(row.order_status, 'awaiting_aggregation');
  return { order, listing, poolId: row.aggregation_pool_id };
};

const runTwiceThenTwiceAtOnce = async () => {
  await runAggregationShortfallJob();
  await runAggregationShortfallJob();
  await Promise.all([runAggregationShortfallJob(), runAggregationShortfallJob()]);
};

const prompts = (order) =>
  notificationsOf(world.buyer.id, 'order.aggregation_shortfall', order.id);

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  district = world.origin.district_id;
  crop = world.ids.crop_id;
  otherBuyerAddressId = await addressOf(world.otherBuyer.id);
  admin = await createAdmin(['settings']);
  cleanup.track('aggregation_thresholds', 'set_by', admin.id);
});

beforeEach(async () => {
  await resetRateLimits();
  await resetAggregation(district, crop);
  await setThreshold(admin, district, crop, '1000');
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

describe('FR-18c shortfall choice: who and when', () => {
  it('is the order’s buyer’s, after the deadline, once', async () => {
    const { order } = await waitingOrder();

    const invalid = await shortfallChoice(world.buyer, order.id, 'maybe');
    assert.equal(invalid.status, 422);
    assert.deepEqual(invalid.body.errors.map((error) => error.field), ['choice']);
    assert.equal((await shortfallChoice(world.buyer, 'nope', 'wait')).status, 422);

    const early = await shortfallChoice(world.buyer, order.id, 'wait');
    assert.equal(early.status, 409);
    assert.equal(early.body.code, 'AGGREGATION_DEADLINE_NOT_PASSED');

    await passDeadline(order.id);
    // Another buyer and the order's farmer: not theirs.
    assert.equal((await shortfallChoice(world.otherBuyer, order.id, 'cancel')).status, 404);
    assert.equal((await shortfallChoice(world.farmer, order.id, 'cancel')).status, 404);

    assert.equal((await shortfallChoice(world.buyer, order.id, 'wait')).status, 200);
    const twice = await shortfallChoice(world.buyer, order.id, 'cancel');
    assert.equal(twice.status, 409);
    assert.equal(twice.body.code, 'SHORTFALL_ALREADY_CHOSEN');
  });

  it('refuses an order that is not waiting, and an answer after the answer period', async () => {
    const listing = await world.liveListing({ available_quantity: '100' });
    const requested = await placeOrder(world.buyer, orderBody(listing.id, world.buyerAddressId));
    const notWaiting = await shortfallChoice(world.buyer, requested.id, 'wait');
    assert.equal(notWaiting.status, 409);
    assert.equal(notWaiting.body.code, 'ORDER_NOT_AWAITING_AGGREGATION');

    const { order } = await waitingOrder();
    await passDeadline(order.id, PAST_ANSWER_PERIOD);
    const late = await shortfallChoice(world.buyer, order.id, 'wait');
    assert.equal(late.status, 409);
    assert.equal(late.body.code, 'SHORTFALL_PERIOD_ENDED');
    assert.equal((await aggregationOf(order.id)).shortfall_choice, null);
  });
});

describe('FR-18c waiting or cancelling', () => {
  it('keeps a waiting buyer counted, with the stock held, for the waiting period', async () => {
    const { order, listing, poolId } = await waitingOrder('20');
    await passDeadline(order.id);

    const res = await shortfallChoice(world.buyer, order.id, 'wait');
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.order_status, 'awaiting_aggregation');
    const row = await aggregationOf(order.id);
    assert.equal(row.shortfall_choice, 'wait');
    assert.ok(row.wait_until > new Date(Date.now() + 47 * 3600 * 1000));
    const [reservation] = await reservationsOf(order.id);
    assert.equal(reservation.status, 'active');
    assert.equal(reservation.expires_at.getTime(), row.wait_until.getTime());
    assert.equal((await poolRow(poolId)).total_kg, '20.000');
    assert.equal(await listingStock(listing.id), '80.000');
    const [notice] = await notificationsOf(world.farmer.id, 'order.aggregation_waiting', order.id);
    assert.ok(notice.params.wait_until);

    const progress = await as(world.buyer, 'get', `/orders/${order.id}/aggregation`);
    assert.equal(progress.body.payload.shortfall.choice, 'wait');
    assert.equal(progress.body.payload.shortfall.can_choose, false);
  });

  it('cancels with no charge, releases the stock and lowers the total', async () => {
    const { order, listing, poolId } = await waitingOrder('20');
    const other = await waitingOrder('15', world.otherBuyer);
    assert.equal(other.poolId, poolId);
    await passDeadline(order.id);

    const progress = await as(world.buyer, 'get', `/orders/${order.id}/aggregation`);
    assert.equal(progress.body.payload.shortfall.can_choose, true);
    assert.ok(progress.body.payload.shortfall.answer_by);

    const res = await shortfallChoice(world.buyer, order.id, 'cancel');
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.order_status, 'cancelled');
    assert.equal(res.body.payload.payment_status, 'unpaid');

    const row = await aggregationOf(order.id);
    assert.equal(row.shortfall_choice, 'cancel');
    assert.equal(row.wait_until, null);
    const [reservation] = await reservationsOf(order.id);
    assert.equal(reservation.status, 'released');
    assert.equal(reservation.release_reason, 'aggregation_shortfall_cancelled');
    assert.equal(await listingStock(listing.id), '100.000');
    assert.equal((await poolRow(poolId)).total_kg, '15.000');
    const last = (await historyOf(order.id)).at(-1);
    assert.deepEqual(
      [last.from_value, last.to_value, last.actor_id],
      ['awaiting_aggregation', 'cancelled', world.buyer.id],
    );
    const [notice] = await notificationsOf(world.farmer.id, 'order.cancelled', order.id);
    assert.equal(notice.params.cause, 'aggregation_shortfall');
    // The other buyer's order is untouched.
    assert.equal((await aggregationOf(other.order.id)).order_status, 'awaiting_aggregation');
  });
});

describe('FR-18b, FR-18c, FR-20g aggregation shortfall job', () => {
  it('asks each buyer past the deadline exactly once', async () => {
    const { order } = await waitingOrder('20');
    const notYet = await waitingOrder('20');
    await passDeadline(order.id);

    await runTwiceThenTwiceAtOnce();

    const sent = await prompts(order);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].params.total_kg, '40.000');
    assert.equal(sent[0].params.threshold_kg, '1000.000');
    assert.ok(sent[0].params.answer_by);
    assert.equal((await prompts(notYet.order)).length, 0);
    // Still counted, with the stock held until the end of the answer period.
    const row = await aggregationOf(order.id);
    assert.equal(row.order_status, 'awaiting_aggregation');
    const [reservation] = await reservationsOf(order.id);
    assert.equal(
      reservation.expires_at.getTime(),
      new Date(sent[0].params.answer_by).getTime(),
    );
  });

  it('ends an unanswered order after the answer period and a wait that ran out', async () => {
    const unanswered = await waitingOrder('20');
    const waited = await waitingOrder('15');
    const stillWaiting = await waitingOrder('10');
    await passDeadline(unanswered.order.id, PAST_ANSWER_PERIOD);
    for (const { order } of [waited, stillWaiting]) {
      await passDeadline(order.id);
      assert.equal((await shortfallChoice(world.buyer, order.id, 'wait')).status, 200);
    }
    await query("UPDATE orders SET wait_until = now() - interval '1 minute' WHERE id = $1", [
      waited.order.id,
    ]);

    await runTwiceThenTwiceAtOnce();

    for (const { order, listing } of [unanswered, waited]) {
      const row = await aggregationOf(order.id);
      assert.equal(row.order_status, 'expired');
      const [reservation] = await reservationsOf(order.id);
      assert.equal(reservation.status, 'released');
      assert.equal(reservation.release_reason, 'aggregation_shortfall_expired');
      assert.equal(await listingStock(listing.id), '100.000');
      const expiries = (await historyOf(order.id)).filter((h) => h.to_value === 'expired');
      assert.equal(expiries.length, 1);
      assert.equal(expiries[0].actor_type, 'system');
      for (const userId of [world.buyer.id, world.farmer.id]) {
        assert.equal(
          (await notificationsOf(userId, 'order.aggregation_expired', order.id)).length,
          1,
        );
      }
    }
    // The expired orders left the total; the one still waiting counts.
    assert.equal((await poolRow(unanswered.poolId)).total_kg, '10.000');
    assert.equal((await aggregationOf(stillWaiting.order.id)).order_status, 'awaiting_aggregation');
    // An order past its deadline that was never prompted is ended, not asked.
    assert.equal((await prompts(unanswered.order)).length, 0);
  });
});
