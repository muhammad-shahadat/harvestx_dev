// Step 16. FR-24a, FR-24b, FR-35c, SCHEMA_PLAN §6: gateway callbacks. A callback only names a
// payment; the fake gateway is asked what happened. A duplicate is applied once, and an answer
// that does not match the attempt is refused.
//
// No real provider is ever called (setupEnv.js). Orders and payments stay on the database.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { historyOf, setUpOrderParties } from './helpers/orders.js';
import { resetAggregation } from './helpers/aggregation.js';
import {
  eventsOf,
  finishAtGateway,
  invoicesOf,
  orderState,
  paymentNotices,
  paymentsOf,
  readyOrder,
  startPaid,
  verify,
  webhook,
} from './helpers/payments.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import {
  resetFakeGateway,
  setFakeGatewayUnavailable,
} from '../src/services/fakePaymentGateway.js';
import { setPaymentGateway } from '../src/services/paymentGatewayService.js';

const cleanup = createCleanup();
const keep = createCleanup();

let world;
let listing;
let operator;
let reconciler;

const ready = () => readyOrder(world, listing, operator);

const eventId = () => `evt_test_${randomUUID()}`;

const callback = (payment, id = eventId()) => ({ event_id: id, merchant_ref: payment.merchant_ref });

const paidOnce = async (orderId) => {
  const history = await historyOf(orderId);
  assert.equal(history.filter((row) => row.to_value === 'confirmed').length, 1);
  const [payment] = await paymentsOf(orderId);
  assert.equal(payment.status, 'succeeded');
  assert.equal((await invoicesOf(orderId)).length, 2);
  const state = await orderState(orderId);
  assert.equal(state.order_status, 'confirmed');
  assert.equal(state.payment_status, 'paid');
};

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  listing = await world.liveListing({ available_quantity: '1000' });
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  reconciler = await createAdmin(['reconciliation']);
  await resetAggregation(world.origin.district_id, world.ids.crop_id);
});

beforeEach(async () => {
  await resetRateLimits();
  resetFakeGateway();
  setPaymentGateway();
});

after(async () => {
  try {
    setPaymentGateway();
    resetFakeGateway();
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-24a a callback is verified with the provider', () => {
  it('applies a successful payment named by the callback', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    await finishAtGateway(payment, 'succeeded');
    const body = callback(payment);

    const res = await webhook(body);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.outcome, 'applied');
    await paidOnce(order.id);
    const [event] = await eventsOf(payment.id);
    assert.equal(event.provider_event_id, body.event_id);
    assert.ok(event.processed_at);
    assert.equal(event.processing_error, null);
    // The gateway's own record is the actor (FR-21c).
    assert.equal((await historyOf(order.id)).at(-1).actor_type, 'gateway');
  });

  it('does not trust the callback: a payment not taken stays unpaid', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    // Somebody claims it was paid; the provider says it is still open.
    const res = await webhook({ ...callback(payment), status: 'succeeded', amount: '1.00' });
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.outcome, 'pending');
    const state = await orderState(order.id);
    assert.equal(state.order_status, 'awaiting_payment');
    assert.equal(state.payment_status, 'pending');
  });

  it('refuses a wrong amount, tells reconciliation staff, and lets the buyer retry', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    await finishAtGateway(payment, 'succeeded', { amount: '1.00' });

    const res = await webhook(callback(payment));
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.outcome, 'refused');
    const [row] = await paymentsOf(order.id);
    assert.equal(row.status, 'failed');
    assert.equal(row.verified_at, null);
    assert.deepEqual(row.raw_verification.refused, ['amount']);
    const state = await orderState(order.id);
    assert.equal(state.order_status, 'awaiting_payment');
    assert.equal(state.payment_status, 'unpaid');
    assert.deepEqual(await invoicesOf(order.id), []);
    const [event] = await eventsOf(payment.id);
    assert.equal(event.processing_error, 'PAYMENT_MISMATCH');

    const [notice] = await paymentNotices(reconciler.id, 'payment.discrepancy', payment.id);
    assert.deepEqual(notice.params.fields, ['amount']);
    assert.equal(notice.params.provider_amount, '1.00');
    assert.equal(notice.params.amount, payment.amount);

    // The same answer again changes nothing and tells nobody again.
    const again = await webhook(callback(payment));
    assert.equal(again.body.payload.outcome, 'refused');
    assert.equal((await paymentNotices(reconciler.id, 'payment.discrepancy', payment.id)).length, 1);

    // FR-24f: the order still awaits payment, and a new attempt may start.
    const retry = await startPaid(world, order.id);
    assert.equal(retry.attempt_no, 2);
  });

  it('refuses a wrong currency', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    await finishAtGateway(payment, 'succeeded', { currency: 'USD' });
    const res = await webhook(callback(payment));
    assert.equal(res.body.payload.outcome, 'refused');
    const [row] = await paymentsOf(order.id);
    assert.deepEqual(row.raw_verification.refused, ['currency']);
    assert.equal((await orderState(order.id)).payment_status, 'unpaid');
  });

  it('closes a failed payment; the order stays awaiting payment (FR-24f)', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    await finishAtGateway(payment, 'failed');
    const res = await webhook(callback(payment));
    assert.equal(res.body.payload.outcome, 'closed');
    const [row] = await paymentsOf(order.id);
    assert.equal(row.status, 'failed');
    const state = await orderState(order.id);
    assert.equal(state.order_status, 'awaiting_payment');
    assert.equal(state.payment_status, 'unpaid');
  });
});

describe('FR-24b each provider transaction is applied once', () => {
  it('applies a resent callback once', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    await finishAtGateway(payment, 'succeeded');
    const body = callback(payment);

    assert.equal((await webhook(body)).body.payload.outcome, 'applied');
    const resent = await webhook(body);
    assert.equal(resent.status, 200);
    assert.equal(resent.body.payload.outcome, 'duplicate');
    await paidOnce(order.id);
    assert.equal((await eventsOf(payment.id)).length, 1);
  });

  it('applies the same callback sent twice at once exactly once', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    await finishAtGateway(payment, 'succeeded');
    const body = callback(payment);

    const results = await Promise.all([webhook(body), webhook(body), webhook(body)]);
    assert.deepEqual(
      results.map((res) => res.status),
      [200, 200, 200],
    );
    assert.deepEqual(
      results.map((res) => res.body.payload.outcome).sort(),
      ['applied', 'duplicate', 'duplicate'],
    );
    await paidOnce(order.id);
  });

  it('applies two different callbacks about one payment, and a verify, once', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    await finishAtGateway(payment, 'succeeded');

    const results = await Promise.all([
      webhook(callback(payment)),
      webhook(callback(payment)),
      verify(world.buyer, payment.id),
    ]);
    const outcomes = results.map((res) => res.body.payload.outcome).sort();
    assert.deepEqual(outcomes, ['applied', 'duplicate', 'duplicate']);
    await paidOnce(order.id);
    assert.equal((await eventsOf(payment.id)).length, 2);
  });
});

describe('callbacks that cannot be applied', () => {
  it('answers 404 for another provider and while the gateway is off', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    const other = await webhook(callback(payment), 'bkash');
    assert.equal(other.status, 404);
    assert.equal(other.body.code, 'PAYMENT_PROVIDER_NOT_FOUND');

    setPaymentGateway(null);
    const off = await webhook(callback(payment));
    assert.equal(off.status, 404);
    assert.equal(off.body.code, 'PAYMENT_PROVIDER_NOT_FOUND');
    assert.deepEqual(await eventsOf(payment.id), []);
  });

  it('refuses a malformed callback', async () => {
    for (const body of [
      {},
      { event_id: 'evt_1' },
      { event_id: 'bad id!', merchant_ref: 'HX-1' },
      { event_id: ['x'], merchant_ref: 'HX-1' },
    ]) {
      const res = await webhook(body);
      assert.equal(res.status, 422, JSON.stringify(body));
    }
    assert.equal((await webhook({ event_id: 'x' }, 'Bad-Name')).status, 422);
  });

  it('stores nothing for a payment this server never started', async () => {
    const id = eventId();
    const res = await webhook({ event_id: id, merchant_ref: `HX-0000-${randomUUID().slice(0, 8)}` });
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.outcome, 'ignored');
    const rows = await query(
      'SELECT id FROM payment_webhook_events WHERE provider_event_id = $1',
      [id],
    );
    assert.deepEqual(rows, []);
  });

  it('keeps a callback the provider could not confirm, and applies it when resent', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    await finishAtGateway(payment, 'succeeded');
    const body = callback(payment);

    setFakeGatewayUnavailable(true);
    const res = await webhook(body);
    assert.equal(res.status, 503);
    assert.equal(res.body.code, 'PAYMENT_GATEWAY_UNAVAILABLE');
    const [event] = await eventsOf(payment.id);
    assert.equal(event.processed_at, null);

    setFakeGatewayUnavailable(false);
    assert.equal((await webhook(body)).body.payload.outcome, 'applied');
    await paidOnce(order.id);
  });
});
