// Step 16. FR-23g, FR-20g, FR-17f, FR-24d, FR-35c, FR-36h: the job that expires unpaid orders,
// payments that arrive after it, and the administrators' late-payment queue.
//
// The database is shared, so the job may also expire other files' leftovers; assertions look only
// at this file's own orders. No real provider is called (setupEnv.js).
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import {
  historyOf,
  listingStock,
  notificationsOf,
  reservationsOf,
  setUpOrderParties,
} from './helpers/orders.js';
import {
  poolRow,
  resetAggregation,
  setThreshold,
  staffNotices,
} from './helpers/aggregation.js';
import { endPaymentPeriod } from './helpers/delivery.js';
import {
  finishAtGateway,
  invoicesOf,
  orderState,
  paymentHistoryOf,
  paymentNotices,
  paymentsOf,
  readyOrder,
  setListingStock,
  startPaid,
  verify,
  webhook,
} from './helpers/payments.js';
import { runExpireUnpaidOrdersJob } from '../src/jobs/expireUnpaidOrdersJob.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { resetFakeGateway } from '../src/services/fakePaymentGateway.js';

const cleanup = createCleanup();
const keep = createCleanup();

let world;
let listing;
let operator;
let refundsAdmin;
let settingsAdmin;
let reconciler;
let district;
let crop;

const ready = (overrides) => readyOrder(world, listing, operator, overrides);

const expire = async (orderId) => {
  await endPaymentPeriod(orderId);
  await runExpireUnpaidOrdersJob();
};

const runTwiceThenTwiceAtOnce = async () => {
  await runExpireUnpaidOrdersJob();
  await runExpireUnpaidOrdersJob();
  await Promise.all([runExpireUnpaidOrdersJob(), runExpireUnpaidOrdersJob()]);
};

const reinstate = (user, paymentId, body = { reason: 'test_reason stock is back' }) =>
  as(user, 'post', `/admin/payments/${paymentId}/reinstate`).send(body);

// The queue is shared by every test file, so a test looks for its own payment page by page.
const findLate = async (user, paymentId, filter = '') => {
  for (let page = 1; ; page += 1) {
    const res = await as(user, 'get', `/admin/late-payments?limit=100&page=${page}${filter}`);
    assert.equal(res.status, 200);
    const found = res.body.payload.items.find((item) => item.id === paymentId);
    if (found || page >= res.body.payload.pagination.total_pages) {
      return found ?? null;
    }
  }
};

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  district = world.origin.district_id;
  crop = world.ids.crop_id;
  listing = await world.liveListing({ available_quantity: '1000' });
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  refundsAdmin = await createAdmin(['refunds']);
  settingsAdmin = await createAdmin(['settings']);
  reconciler = await createAdmin(['reconciliation']);
  cleanup.track('aggregation_thresholds', 'set_by', settingsAdmin.id);
});

beforeEach(async () => {
  await resetRateLimits();
  resetFakeGateway();
  await resetAggregation(district, crop);
  await setListingStock(listing.id, '1000');
});

after(async () => {
  try {
    resetFakeGateway();
    await resetAggregation(district, crop);
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-23g, FR-20g expire unpaid orders', () => {
  it('expires the order, releases its stock and tells both parties, once', async () => {
    const order = await ready({ quantity: '30' });
    const payment = await startPaid(world, order.id);
    const held = await listingStock(listing.id);
    await endPaymentPeriod(order.id);

    await runTwiceThenTwiceAtOnce();

    const state = await orderState(order.id);
    assert.equal(state.order_status, 'expired');
    // The open attempt no longer makes the order pending (FR-21b).
    assert.equal(state.payment_status, 'unpaid');
    assert.equal(
      await listingStock(listing.id),
      (await query('SELECT ($1::numeric + 30)::numeric(14,3)::text AS v', [held]))[0].v,
    );
    const [reservation] = await reservationsOf(order.id);
    assert.equal(reservation.status, 'released');
    assert.equal(reservation.release_reason, 'payment_period_ended');
    const expiries = (await historyOf(order.id)).filter((row) => row.to_value === 'expired');
    assert.deepEqual(expiries, [
      {
        from_value: 'awaiting_payment',
        to_value: 'expired',
        actor_type: 'system',
        actor_id: null,
        reason: null,
      },
    ]);
    assert.deepEqual(
      (await paymentHistoryOf(order.id)).map((row) => [row.from_value, row.to_value, row.actor_type]),
      [
        ['unpaid', 'pending', 'user'],
        ['pending', 'unpaid', 'system'],
      ],
    );
    for (const user of [world.buyer, world.farmer]) {
      assert.equal((await notificationsOf(user.id, 'order.payment_expired', order.id)).length, 1);
    }
    // The attempt stays open: if money arrives, it is a late payment (FR-24d).
    assert.equal((await paymentsOf(order.id))[0].status, payment.status);
  });

  it('leaves an order alone while its payment period runs, and a paid order', async () => {
    const open = await ready();
    const paid = await ready();
    const payment = await startPaid(world, paid.id);
    await finishAtGateway(payment, 'succeeded');
    assert.equal((await verify(world.buyer, payment.id)).status, 200);
    await endPaymentPeriod(paid.id);

    await runExpireUnpaidOrdersJob();
    assert.equal((await orderState(open.id)).order_status, 'awaiting_payment');
    assert.equal((await orderState(paid.id)).order_status, 'confirmed');
  });

  it('takes a pooled order out of its total and tells operations (FR-17f)', async () => {
    await setThreshold(settingsAdmin, district, crop, '10');
    const order = await ready({ quantity: '20' });
    const { aggregation_pool_id: poolId } = await orderState(order.id);
    assert.ok(poolId);
    const before = await poolRow(poolId);

    await expire(order.id);
    const pool = await poolRow(poolId);
    assert.equal(
      pool.total_kg,
      (await query('SELECT ($1::numeric - 20)::numeric(14,3)::text AS v', [before.total_kg]))[0].v,
    );
    const notices = await staffNotices(operator.id, 'aggregation.pool_reduced', poolId);
    assert.ok(notices.some((notice) => notice.params.order_id === order.id));
  });
});

describe('FR-24d a payment that arrives after the order expired', () => {
  it('reinstates the order when the stock is still there', async () => {
    const order = await ready({ quantity: '25' });
    const payment = await startPaid(world, order.id);
    await expire(order.id);
    const stock = await listingStock(listing.id);

    await finishAtGateway(payment, 'succeeded');
    const res = await webhook({ event_id: `evt_${randomUUID()}`, merchant_ref: payment.merchant_ref });
    assert.equal(res.body.payload.outcome, 'applied');

    const state = await orderState(order.id);
    assert.equal(state.order_status, 'confirmed');
    assert.equal(state.payment_status, 'paid');
    const [row] = await paymentsOf(order.id);
    assert.equal(row.is_late, true);
    assert.equal(row.late_resolution, 'reinstated');
    // The stock is taken again, and held for the buyer for good.
    assert.equal(
      await listingStock(listing.id),
      (await query('SELECT ($1::numeric - 25)::numeric(14,3)::text AS v', [stock]))[0].v,
    );
    assert.deepEqual(
      (await reservationsOf(order.id)).map((reservation) => reservation.status),
      ['released', 'consumed'],
    );
    const last = (await historyOf(order.id)).at(-1);
    assert.deepEqual(
      [last.from_value, last.to_value, last.actor_type, last.reason],
      ['expired', 'confirmed', 'gateway', 'late_payment_reinstated'],
    );
    assert.equal((await invoicesOf(order.id)).length, 2);
  });

  it('puts the order back in its pool total when the pool is still open', async () => {
    await setThreshold(settingsAdmin, district, crop, '10');
    const order = await ready({ quantity: '20' });
    const { aggregation_pool_id: poolId } = await orderState(order.id);
    const payment = await startPaid(world, order.id);
    await expire(order.id);
    const reduced = await poolRow(poolId);

    await finishAtGateway(payment, 'succeeded');
    assert.equal((await verify(world.buyer, payment.id)).body.payload.outcome, 'applied');
    const pool = await poolRow(poolId);
    assert.equal(
      pool.total_kg,
      (await query('SELECT ($1::numeric + 20)::numeric(14,3)::text AS v', [reduced.total_kg]))[0].v,
    );
    const notices = await staffNotices(operator.id, 'aggregation.pool_restored', poolId);
    assert.ok(notices.some((notice) => notice.params.order_id === order.id));
  });

  it('flags the payment for an administrator when the stock is gone', async () => {
    const order = await ready({ quantity: '40' });
    const payment = await startPaid(world, order.id);
    await expire(order.id);
    await setListingStock(listing.id, '5');

    await finishAtGateway(payment, 'succeeded');
    const res = await verify(world.buyer, payment.id);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.outcome, 'late');
    assert.equal(res.body.payload.order.order_status, 'expired');
    // The buyer's money is visible as paid until it is refunded or the order reinstated.
    assert.equal(res.body.payload.order.payment_status, 'paid');
    const [row] = await paymentsOf(order.id);
    assert.equal(row.status, 'succeeded');
    assert.equal(row.late_resolution, 'refund_required');
    assert.equal(await listingStock(listing.id), '5.000');
    assert.deepEqual(await invoicesOf(order.id), []);
    assert.equal(
      (await notificationsOf(world.buyer.id, 'payment.late_refund_required', order.id)).length,
      1,
    );
    assert.equal((await paymentNotices(refundsAdmin.id, 'payment.late_received', payment.id)).length, 1);
  });

  it('flags money paid for an order that was cancelled meanwhile', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    // The buyer paid at the gateway, but before the server heard of it the attempt was taken as
    // abandoned and the order cancelled.
    await finishAtGateway(payment, 'succeeded');
    await query(`UPDATE payments SET status = 'cancelled' WHERE id = $1`, [payment.id]);
    await query(
      `UPDATE orders SET order_status = 'cancelled', payment_status = 'unpaid' WHERE id = $1`,
      [order.id],
    );
    const res = await verify(world.buyer, payment.id);
    assert.equal(res.body.payload.outcome, 'late');
    const [row] = await paymentsOf(order.id);
    assert.equal(row.status, 'succeeded');
    assert.equal(row.late_resolution, 'refund_required');
    assert.equal((await orderState(order.id)).order_status, 'cancelled');
  });
});

describe('FR-24d, FR-35c, FR-36h the late-payment queue and reinstating', () => {
  const flaggedPayment = async (quantity = '40') => {
    const order = await ready({ quantity });
    const payment = await startPaid(world, order.id);
    await expire(order.id);
    await setListingStock(listing.id, '1');
    await finishAtGateway(payment, 'succeeded');
    assert.equal((await verify(world.buyer, payment.id)).body.payload.outcome, 'late');
    return { order, payment };
  };

  it('lists late payments for administrators holding refunds only', async () => {
    const { order, payment } = await flaggedPayment();
    const item = await findLate(refundsAdmin, payment.id, '&late_resolution=refund_required');
    assert.ok(item);
    assert.equal(item.order_id, order.id);
    assert.equal(item.order_status, 'expired');
    assert.equal(item.listing_available_quantity, '1.000');
    assert.equal(item.quantity, '40.000');
    assert.equal(await findLate(refundsAdmin, payment.id, '&late_resolution=reinstated'), null);

    for (const user of [reconciler, operator, world.buyer, world.farmer]) {
      const res = await as(user, 'get', '/admin/late-payments');
      assert.equal(res.status, 403);
    }
    const bad = await as(refundsAdmin, 'get', '/admin/late-payments?late_resolution=lost');
    assert.equal(bad.status, 422);
  });

  it('fails while the stock is short, then reinstates once and audits it', async () => {
    const { order, payment } = await flaggedPayment('40');

    const short = await reinstate(refundsAdmin, payment.id);
    assert.equal(short.status, 409);
    assert.equal(short.body.code, 'STOCK_UNAVAILABLE');
    assert.equal((await orderState(order.id)).order_status, 'expired');

    await setListingStock(listing.id, '100');
    const res = await reinstate(refundsAdmin, payment.id);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.late_resolution, 'reinstated');
    assert.equal(res.body.payload.order_status, 'confirmed');
    assert.equal(await listingStock(listing.id), '60.000');
    const last = (await historyOf(order.id)).at(-1);
    assert.deepEqual(
      [last.from_value, last.to_value, last.actor_type, last.actor_id],
      ['expired', 'confirmed', 'user', refundsAdmin.id],
    );
    assert.equal((await invoicesOf(order.id)).length, 2);
    const [audit] = await query(
      `SELECT actor_id, action, reason, old_values, new_values FROM audit_entries
        WHERE entity_type = 'payment' AND entity_id = $1 AND action = 'payment.reinstate'`,
      [payment.id],
    );
    assert.equal(audit.actor_id, refundsAdmin.id);
    assert.equal(audit.action, 'payment.reinstate');
    assert.equal(audit.reason, 'test_reason stock is back');
    assert.deepEqual(audit.new_values, { late_resolution: 'reinstated', order_status: 'confirmed' });
    for (const user of [world.buyer, world.farmer]) {
      assert.equal((await notificationsOf(user.id, 'order.paid', order.id)).length, 1);
    }

    const twice = await reinstate(refundsAdmin, payment.id);
    assert.equal(twice.status, 409);
    assert.equal(twice.body.code, 'PAYMENT_NOT_REINSTATABLE');
  });

  it('reinstates once when two administrators try at the same moment', async () => {
    const { order, payment } = await flaggedPayment('10');
    await setListingStock(listing.id, '100');
    const other = await createAdmin(['refunds']);
    const results = await Promise.all([reinstate(refundsAdmin, payment.id), reinstate(other, payment.id)]);
    assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
    assert.equal(await listingStock(listing.id), '90.000');
    assert.equal(
      (await historyOf(order.id)).filter((row) => row.to_value === 'confirmed').length,
      1,
    );
  });

  it('needs refunds, a reason, and a payment that is flagged', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    for (const user of [reconciler, operator, world.buyer]) {
      assert.equal((await reinstate(user, payment.id)).status, 403);
    }
    const noReason = await reinstate(refundsAdmin, payment.id, {});
    assert.equal(noReason.status, 422);
    assert.deepEqual(noReason.body.errors.map((error) => error.field), ['reason']);
    const notLate = await reinstate(refundsAdmin, payment.id);
    assert.equal(notLate.status, 409);
    assert.equal(notLate.body.code, 'PAYMENT_NOT_REINSTATABLE');
    assert.equal((await reinstate(refundsAdmin, randomUUID())).status, 404);
  });
});
