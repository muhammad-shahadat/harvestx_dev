// Step 16 follow-up. API_PLAN decision 3, FR-24a, FR-24b, FR-24c, FR-24f, FR-40g: the fake gateway
// keeps its state in the database, so a payment started before a restart can be completed and
// verified after it. POST /fake-gateway/sessions/:merchant_ref/complete, and fake payments that
// look exactly like real ones.
//
// No real provider is ever called (setupEnv.js). A "restart" loads a fresh copy of the gateway
// module, which shares nothing in memory with the one that started the payment.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { setUpOrderParties } from './helpers/orders.js';
import { resetAggregation } from './helpers/aggregation.js';
import {
  invoicesOf,
  orderState,
  payBody,
  paymentsOf,
  readyOrder,
  startPaid,
  startPayment,
  verify,
  webhook,
} from './helpers/payments.js';
import { env } from '../src/config/env.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import {
  createFakeGateway,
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

const completePath = (payment) => `/fake-gateway/sessions/${payment.merchant_ref}/complete`;

const complete = (user, payment, body) => as(user, 'post', completePath(payment)).send(body);

// A server restart, as far as the gateway can tell: a new copy of its module and a new gateway
// object, with nothing carried over from the one that started the payment.
const restartGateway = async () => {
  const fresh = await import(
    new URL(`../src/services/fakePaymentGateway.js?restart=${randomUUID()}`, import.meta.url).href
  );
  setPaymentGateway(fresh.createFakeGateway({ appUrl: env.appUrl }));
};

const outcomesOf = (paymentId) =>
  query(
    `SELECT actor_type, actor_id, new_values FROM audit_entries
      WHERE entity_type = 'payment' AND entity_id = $1 AND action = 'fake_gateway.complete'
      ORDER BY id`,
    [paymentId],
  );

// What a buyer sees of a payment, the same with any gateway (paymentModel.js PAYMENT_COLUMNS).
const PAYMENT_FIELDS = [
  'amount',
  'attempt_no',
  'currency',
  'gateway',
  'id',
  'initiated_at',
  'is_late',
  'late_resolution',
  'merchant_ref',
  'order_id',
  'provider_txn_id',
  'status',
  'updated_at',
  'verified_at',
];

const SIMULATED = /fake|demo|simulat|test mode/i;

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

describe('decision 3 the fake gateway survives a restart', () => {
  it('completes and verifies a payment started before the restart (FR-24a)', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    await restartGateway();

    // Still open at the gateway, with its page to return to.
    const open = await verify(world.buyer, payment.id);
    assert.equal(open.status, 200);
    assert.equal(open.body.payload.outcome, 'pending');
    assert.equal(
      open.body.payload.redirect_url,
      `${env.appUrl}/payments/fake/${encodeURIComponent(payment.merchant_ref)}`,
    );

    const done = await complete(world.buyer, payment, { outcome: 'success' });
    assert.equal(done.status, 200);
    assert.equal(done.body.payload.status, 'succeeded');
    assert.equal(done.body.payload.changed, true);
    // Nothing changes on the order until the server asks the gateway.
    assert.equal((await orderState(order.id)).payment_status, 'pending');

    await restartGateway();
    const res = await verify(world.buyer, payment.id);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.outcome, 'applied');
    assert.equal(res.body.payload.payment.status, 'succeeded');
    assert.equal(res.body.payload.payment.provider_txn_id, done.body.payload.provider_txn_id);
    const state = await orderState(order.id);
    assert.equal(state.order_status, 'confirmed');
    assert.equal(state.payment_status, 'paid');
  });

  it('applies the callback sent after a restart (FR-24b)', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    await restartGateway();
    const done = await complete(world.buyer, payment, { outcome: 'success' });
    assert.equal(done.status, 200);

    await restartGateway();
    const { path, body } = done.body.payload.webhook;
    assert.equal(path, '/api/v1/payments/webhooks/fake');
    const res = await webhook(body);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.outcome, 'applied');
    // Sent again, it is applied once.
    assert.equal((await webhook(body)).body.payload.outcome, 'duplicate');
    assert.equal((await orderState(order.id)).payment_status, 'paid');
    assert.equal((await invoicesOf(order.id)).length, 2);
  });
});

describe('decision 3 fake payments look exactly like real ones', () => {
  it('adds no field or label to the payment, invoice or receipt', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    assert.deepEqual(Object.keys(payment).sort(), PAYMENT_FIELDS);
    await complete(world.buyer, payment, { outcome: 'success' });
    const res = await verify(world.buyer, payment.id);
    const verified = res.body.payload.payment;
    assert.deepEqual(Object.keys(verified).sort(), PAYMENT_FIELDS);
    // The transaction id is shaped like a provider's, with no prefix.
    assert.match(verified.provider_txn_id, /^[0-9A-F]{16}$/);
    for (const [field, value] of Object.entries(verified)) {
      if (field !== 'gateway') {
        assert.doesNotMatch(String(value), SIMULATED, field);
      }
    }

    const documents = await invoicesOf(order.id);
    assert.deepEqual(
      documents.map((row) => row.kind),
      ['invoice', 'receipt'],
    );
    for (const document of documents) {
      assert.equal(document.amounts.provider_txn_id, verified.provider_txn_id);
      assert.doesNotMatch(JSON.stringify(document.amounts), SIMULATED);
      const page = await as(world.buyer, 'get', `/invoices/${document.id}/download`);
      assert.equal(page.status, 200);
      assert.doesNotMatch(page.text, SIMULATED);
    }
  });
});

describe('decision 3 POST /fake-gateway/sessions/:merchant_ref/complete', () => {
  it('validates the outcome and the reference', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    for (const body of [{}, { outcome: 'succeeded' }, { outcome: 'failed' }, { outcome: 'maybe' }]) {
      const res = await complete(world.buyer, payment, body);
      assert.equal(res.status, 422, JSON.stringify(body));
      assert.equal(res.body.code, 'VALIDATION_FAILED');
      assert.deepEqual(res.body.errors.map((error) => error.field), ['outcome']);
    }
    const bad = await as(world.buyer, 'post', '/fake-gateway/sessions/no%20spaces/complete').send({
      outcome: 'success',
    });
    assert.equal(bad.status, 422);
    assert.deepEqual(await outcomesOf(payment.id), []);
  });

  it("is the paying buyer's alone; anyone else gets 404 (FR-40g)", async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    for (const user of [world.otherBuyer, world.farmer, operator, reconciler]) {
      const res = await complete(user, payment, { outcome: 'success' });
      assert.equal(res.status, 404, `${res.status} ${JSON.stringify(res.body)}`);
      assert.equal(res.body.code, 'PAYMENT_NOT_FOUND');
    }
    const unknown = await complete(world.buyer, { merchant_ref: `test-${randomUUID()}` }, {
      outcome: 'success',
    });
    assert.equal(unknown.status, 404);
    assert.deepEqual(await outcomesOf(payment.id), []);
    const anonymous = await api()
      .post(`/api/v1${completePath(payment)}`)
      .send({ outcome: 'success' });
    assert.equal(anonymous.status, 401);
  });

  it('records the outcome once, as the buyer, in the audit log', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    const first = await complete(world.buyer, payment, { outcome: 'failure' });
    assert.equal(first.status, 200);
    assert.equal(first.body.payload.status, 'failed');
    assert.equal(first.body.payload.provider_txn_id, null);

    // The provider's page is finished; choosing again changes nothing.
    const again = await complete(world.buyer, payment, { outcome: 'success' });
    assert.equal(again.status, 200);
    assert.equal(again.body.payload.changed, false);
    assert.equal(again.body.payload.status, 'failed');

    const rows = await outcomesOf(payment.id);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].actor_type, 'user');
    assert.equal(rows[0].actor_id, world.buyer.id);
    assert.deepEqual(rows[0].new_values, {
      status: 'failed',
      provider_txn_id: null,
      amount: payment.amount,
      currency: 'BDT',
    });
  });

  it('SCHEMA_PLAN §6: two completions at once record one outcome', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    const answers = await Promise.all([
      complete(world.buyer, payment, { outcome: 'success' }),
      complete(world.buyer, payment, { outcome: 'cancelled' }),
    ]);
    for (const res of answers) {
      assert.equal(res.status, 200);
    }
    assert.equal(answers[0].body.payload.status, answers[1].body.payload.status);
    assert.deepEqual(answers.map((res) => res.body.payload.changed).sort(), [false, true]);
    assert.equal((await outcomesOf(payment.id)).length, 1);
  });

  it('finds no session for an attempt the gateway never took (FR-24c)', async () => {
    const order = await ready();
    setFakeGatewayUnavailable(true);
    const failedStart = await startPayment(world.buyer, order.id, await payBody(world, order.id));
    assert.equal(failedStart.status, 503);
    setFakeGatewayUnavailable(false);
    const [closed] = await paymentsOf(order.id);
    assert.equal(closed.status, 'failed');
    const res = await complete(world.buyer, closed, { outcome: 'success' });
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'PAYMENT_NOT_FOUND');

    // The server stopped between writing an attempt and handing it over: still `initiated`.
    const payment = await startPaid(world, order.id);
    await query(`UPDATE payments SET status = 'initiated' WHERE id = $1`, [payment.id]);
    assert.equal((await complete(world.buyer, payment, { outcome: 'success' })).status, 404);
    assert.deepEqual(await outcomesOf(payment.id), []);
  });

  it('answers 404 when the gateway is not the fake', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    setPaymentGateway(null);
    const res = await complete(world.buyer, payment, { outcome: 'success' });
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'ROUTE_NOT_FOUND');
    assert.deepEqual(await outcomesOf(payment.id), []);
  });
});

describe('FR-24f a failed or cancelled payment leaves the order awaiting payment', () => {
  for (const [outcome, status] of [
    ['failure', 'failed'],
    ['cancelled', 'cancelled'],
  ]) {
    it(`closes the attempt as ${status}`, async () => {
      const order = await ready();
      const payment = await startPaid(world, order.id);
      assert.equal((await complete(world.buyer, payment, { outcome })).status, 200);
      const res = await verify(world.buyer, payment.id);
      assert.equal(res.status, 200);
      assert.equal(res.body.payload.outcome, 'closed');
      assert.equal(res.body.payload.payment.status, status);
      assert.equal(res.body.payload.payment.provider_txn_id, null);
      const state = await orderState(order.id);
      assert.equal(state.order_status, 'awaiting_payment');
      assert.equal(state.payment_status, 'unpaid');
      assert.deepEqual(await invoicesOf(order.id), []);
    });
  }
});

describe('decision 3 the gateway is asked for exactly the attempt', () => {
  it('refuses a start that does not match the committed attempt', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    const gateway = createFakeGateway({ appUrl: env.appUrl });
    const asked = {
      merchantRef: payment.merchant_ref,
      amount: payment.amount,
      currency: payment.currency,
      customerRef: world.buyer.id,
    };
    assert.ok((await gateway.startPayment(asked)).redirectUrl);
    for (const wrong of [
      { amount: '1.00' },
      { currency: 'USD' },
      { customerRef: world.otherBuyer.id },
      { merchantRef: `test-${randomUUID()}` },
    ]) {
      await assert.rejects(gateway.startPayment({ ...asked, ...wrong }), JSON.stringify(wrong));
    }
  });
});
