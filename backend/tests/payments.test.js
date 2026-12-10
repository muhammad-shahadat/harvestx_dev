// Step 16. FR-23a, FR-23d, FR-23e, FR-24a, FR-24c, FR-24f, FR-21b, FR-40f, FR-40g, decision 3,
// decision 5: starting a payment through the fake gateway, checking it, and who may see it.
//
// No real provider is ever called: the gateway is the in-memory fake (setupEnv.js). Orders,
// payments and what they reference stay on the database (see orderResponses.test.js).
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, createCleanup } from './helpers/index.js';
import { as } from './helpers/data.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import {
  historyOf,
  listingStock,
  notificationsOf,
  orderBody,
  placeOrder,
  reservationsOf,
  setUpOrderParties,
} from './helpers/orders.js';
import { acceptAs, resetAggregation } from './helpers/aggregation.js';
import { endPaymentPeriod } from './helpers/delivery.js';
import {
  acknowledgementsOf,
  finishAtGateway,
  invoicesOf,
  orderState,
  payBody,
  paymentHistoryOf,
  paymentsOf,
  raiseTotal,
  readyOrder,
  startPaid,
  startPayment,
  verify,
} from './helpers/payments.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { resetFakeGateway, setFakeGatewayUnavailable } from '../src/services/fakePaymentGateway.js';
import { setPaymentGateway } from '../src/services/paymentGatewayService.js';

const cleanup = createCleanup();
const keep = createCleanup();

let world;
let listing;
let operator;
let reconciler;
let refundsAdmin;

const ready = (overrides) => readyOrder(world, listing, operator, overrides);

const totalOf = async (orderId) =>
  (await as(world.buyer, 'get', `/orders/${orderId}/checkout`)).body.payload.total_payable;

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  listing = await world.liveListing({ available_quantity: '1000' });
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  reconciler = await createAdmin(['reconciliation']);
  refundsAdmin = await createAdmin(['refunds']);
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

describe('FR-23d, FR-19c starting a payment: validation', () => {
  it('requires the terms version and the policy versions, as whole numbers', async () => {
    const order = await ready();
    const cases = [
      [{}, ['snapshot_version', 'policy_versions.cancellation', 'policy_versions.adjustment']],
      [{ snapshot_version: 'two', policy_versions: { cancellation: 1, adjustment: 0 } }, [
        'snapshot_version',
        'policy_versions.adjustment',
      ]],
    ];
    for (const [body, fields] of cases) {
      const res = await startPayment(world.buyer, order.id, body);
      assert.equal(res.status, 422);
      assert.equal(res.body.code, 'VALIDATION_FAILED');
      assert.deepEqual(res.body.errors.map((error) => error.field).sort(), fields.sort());
    }
    const bad = await startPayment(world.buyer, 'not-an-id', await payBody(world, order.id));
    assert.equal(bad.status, 422);
    assert.deepEqual(await paymentsOf(order.id), []);
  });

  it('charges the server total and ignores any amount the client sends', async () => {
    const order = await ready();
    const body = { ...(await payBody(world, order.id)), amount: '1.00', total_payable: '1.00' };
    const res = await startPayment(world.buyer, order.id, body);
    assert.equal(res.status, 201);
    const { payment } = res.body.payload;
    assert.equal(payment.amount, await totalOf(order.id));
    assert.equal(typeof payment.amount, 'string');
    assert.equal(payment.currency, 'BDT');
    assert.equal(payment.status, 'pending');
    assert.equal(payment.attempt_no, 1);
    assert.equal(payment.merchant_ref, `${order.order_number}-1`);
    assert.equal(payment.gateway, 'fake');
    assert.equal(res.body.payload.resumed, false);
    assert.match(res.body.payload.redirect_url, /^http:\/\/app\.test\/payments\/fake\//);
    // The fake gateway refuses a start that differs from the attempt, so it was asked for this
    // amount (fakeGateway.test.js). Nothing about cards is kept (FR-40f).
    assert.equal('raw_verification' in payment, false);
  });

  it('refuses terms the buyer did not see, and policies they did not read', async () => {
    const order = await ready();
    const body = await payBody(world, order.id);
    const stale = await startPayment(world.buyer, order.id, {
      ...body,
      snapshot_version: body.snapshot_version - 1,
    });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.code, 'ORDER_TERMS_CHANGED');

    const unread = await startPayment(world.buyer, order.id, {
      ...body,
      policy_versions: { ...body.policy_versions, adjustment: body.policy_versions.adjustment + 1 },
    });
    assert.equal(unread.status, 422);
    assert.equal(unread.body.code, 'POLICY_VERSION_MISMATCH');
    assert.deepEqual(unread.body.errors.map((error) => error.field), ['policy_versions.adjustment']);
    assert.deepEqual(await paymentsOf(order.id), []);
  });
});

describe('FR-40g, FR-24 who may pay', () => {
  it("lets only the order's buyer pay; anyone else gets 404", async () => {
    const order = await ready();
    const body = await payBody(world, order.id);
    for (const user of [world.farmer, world.otherBuyer, world.otherFarmer, operator, reconciler]) {
      const res = await startPayment(user, order.id, body);
      assert.equal(res.status, 404, `${res.status} ${JSON.stringify(res.body)}`);
      assert.equal(res.body.code, 'ORDER_NOT_FOUND');
    }
    assert.equal((await startPayment(world.buyer, randomUUID(), body)).status, 404);
    assert.deepEqual(await paymentsOf(order.id), []);
  });
});

describe('FR-23a payment is refused until every condition holds', () => {
  it('names the first missing condition, like the checkout', async () => {
    const order = await placeOrder(world.buyer, orderBody(listing.id, world.buyerAddressId));
    const early = await startPayment(world.buyer, order.id, await payBody(world, order.id));
    assert.equal(early.status, 409);
    assert.equal(early.body.code, 'AWAITING_FARMER_RESPONSE');
    assert.equal(early.body.errors.length, 2);

    assert.equal((await acceptAs(world.farmer, order.id, world.versions)).status, 200);
    const unplanned = await startPayment(world.buyer, order.id, await payBody(world, order.id));
    assert.equal(unplanned.status, 409);
    assert.equal(unplanned.body.code, 'DELIVERY_PLAN_PENDING');
    assert.deepEqual(await paymentsOf(order.id), []);
  });

  it('refuses after the payment period, before the job has run (FR-23g)', async () => {
    const order = await ready();
    const body = await payBody(world, order.id);
    await endPaymentPeriod(order.id);
    const res = await startPayment(world.buyer, order.id, body);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'PAYMENT_PERIOD_ENDED');
  });
});

describe('FR-24c one open attempt, checked with the gateway before another', () => {
  it('records the start, the buyer acknowledgements and the pending payment status', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    const state = await orderState(order.id);
    assert.equal(state.order_status, 'awaiting_payment');
    assert.equal(state.payment_status, 'pending');
    assert.deepEqual(await paymentHistoryOf(order.id), [
      {
        from_value: 'unpaid',
        to_value: 'pending',
        actor_type: 'user',
        actor_id: world.buyer.id,
        reason: null,
      },
    ]);
    // FR-23d, FR-22a, FR-28g: what the buyer confirmed is on record.
    assert.deepEqual(await acknowledgementsOf(world.buyer.id, order.id), [
      { policy_kind: 'adjustment', policy_version: world.versions.adjustment },
      { policy_kind: 'cancellation', policy_version: world.versions.cancellation },
    ]);
    // Cancelling is refused while money may be moving (FR-22b).
    const cancel = await as(world.buyer, 'post', `/orders/${order.id}/cancel`).send({});
    assert.equal(cancel.status, 409);
    assert.equal(cancel.body.code, 'PAYMENT_IN_PROGRESS');
    assert.equal(payment.status, 'pending');
  });

  it('resumes the attempt still open at the gateway instead of starting another', async () => {
    const order = await ready();
    const first = await startPaid(world, order.id);
    const again = await startPayment(world.buyer, order.id, await payBody(world, order.id));
    assert.equal(again.status, 200);
    assert.equal(again.body.payload.resumed, true);
    assert.equal(again.body.payload.payment.id, first.id);
    assert.ok(again.body.payload.redirect_url);
    assert.equal((await paymentsOf(order.id)).length, 1);
  });

  it('closes a failed attempt and starts a new one; the order still awaits payment (FR-24f)', async () => {
    const order = await ready();
    const first = await startPaid(world, order.id);
    await finishAtGateway(first, 'failed');
    const again = await startPayment(world.buyer, order.id, await payBody(world, order.id));
    assert.equal(again.status, 201);
    assert.equal(again.body.payload.payment.attempt_no, 2);
    assert.equal(again.body.payload.payment.merchant_ref, `${order.order_number}-2`);
    const rows = await paymentsOf(order.id);
    assert.deepEqual(
      rows.map((row) => row.status),
      ['failed', 'pending'],
    );
    const state = await orderState(order.id);
    assert.equal(state.order_status, 'awaiting_payment');
    assert.equal(state.payment_status, 'pending');
  });

  it('applies a payment the gateway already took, and then refuses another', async () => {
    const order = await ready();
    const first = await startPaid(world, order.id);
    await finishAtGateway(first, 'succeeded');
    const again = await startPayment(world.buyer, order.id, await payBody(world, order.id));
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'ALREADY_PAID');
    assert.equal((await orderState(order.id)).payment_status, 'paid');
    assert.equal((await paymentsOf(order.id)).length, 1);
  });
});

describe('decision 3 the gateway can be switched off or be unreachable', () => {
  it('refuses new payments with 503 while the gateway is off; reads still work', async () => {
    const order = await ready();
    const paid = await ready();
    const payment = await startPaid(world, paid.id);
    setPaymentGateway(null);

    const res = await startPayment(world.buyer, order.id, await payBody(world, order.id));
    assert.equal(res.status, 503);
    assert.equal(res.body.code, 'PAYMENT_GATEWAY_OFF');
    const check = await verify(world.buyer, payment.id);
    assert.equal(check.status, 503);
    assert.equal(check.body.code, 'PAYMENT_GATEWAY_OFF');
    assert.deepEqual(await paymentsOf(order.id), []);
    assert.equal((await as(world.buyer, 'get', `/orders/${paid.id}/payments`)).status, 200);
  });

  it('closes the attempt when the gateway cannot be reached, so the buyer may retry', async () => {
    const order = await ready();
    setFakeGatewayUnavailable(true);
    const res = await startPayment(world.buyer, order.id, await payBody(world, order.id));
    assert.equal(res.status, 503);
    assert.equal(res.body.code, 'PAYMENT_GATEWAY_UNAVAILABLE');
    const [attempt] = await paymentsOf(order.id);
    assert.equal(attempt.status, 'failed');
    const state = await orderState(order.id);
    assert.equal(state.payment_status, 'unpaid');
    assert.deepEqual(
      (await paymentHistoryOf(order.id)).map((row) => [row.from_value, row.to_value, row.actor_type]),
      [
        ['unpaid', 'pending', 'user'],
        ['pending', 'unpaid', 'system'],
      ],
    );

    setFakeGatewayUnavailable(false);
    const retry = await startPayment(world.buyer, order.id, await payBody(world, order.id));
    assert.equal(retry.status, 201);
    assert.equal(retry.body.payload.payment.attempt_no, 2);
  });
});

describe('FR-24a, FR-24b verifying a payment with the gateway', () => {
  it('confirms the order, consumes the held stock and issues the documents', async () => {
    const order = await ready({ quantity: '20' });
    const stockBefore = await listingStock(listing.id);
    const payment = await startPaid(world, order.id);
    await finishAtGateway(payment, 'succeeded');

    const res = await verify(world.buyer, payment.id);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.outcome, 'applied');
    assert.equal(res.body.payload.payment.status, 'succeeded');
    // Shaped like a provider's id, with nothing marking it as simulated.
    assert.match(res.body.payload.payment.provider_txn_id, /^[0-9A-F]{16}$/);
    assert.match(res.body.payload.payment.verified_at, /Z$/);
    assert.equal(res.body.payload.order.order_status, 'confirmed');
    assert.equal(res.body.payload.order.payment_status, 'paid');
    assert.equal('raw_verification' in res.body.payload.payment, false);

    // The stock was taken at acceptance and is now the buyer's (FR-20e).
    assert.equal(await listingStock(listing.id), stockBefore);
    const [reservation] = await reservationsOf(order.id);
    assert.equal(reservation.status, 'consumed');
    assert.equal(reservation.expires_at, null);

    assert.deepEqual(
      (await historyOf(order.id)).map((row) => [row.from_value, row.to_value, row.actor_type]).at(-1),
      ['awaiting_payment', 'confirmed', 'gateway'],
    );
    assert.deepEqual(
      (await paymentHistoryOf(order.id)).map((row) => [row.from_value, row.to_value, row.actor_type]),
      [
        ['unpaid', 'pending', 'user'],
        ['pending', 'paid', 'gateway'],
      ],
    );
    // FR-24e, decision 7.
    const documents = await invoicesOf(order.id);
    assert.deepEqual(
      documents.map((row) => row.document_number),
      [`INV-${order.order_number}-1`, `RCT-${order.order_number}-1`],
    );
    assert.equal(documents[0].amounts.amount_paid, payment.amount);
    // FR-37a: both parties hear of it.
    for (const user of [world.buyer, world.farmer]) {
      assert.equal((await notificationsOf(user.id, 'order.paid', order.id)).length, 1);
    }

    // FR-24b: asking again changes nothing and does not ask the gateway.
    const again = await verify(world.buyer, payment.id);
    assert.equal(again.status, 200);
    assert.equal(again.body.payload.outcome, 'duplicate');
    assert.equal((await invoicesOf(order.id)).length, 2);
    assert.equal(
      (await paymentHistoryOf(order.id)).filter((row) => row.to_value === 'paid').length,
      1,
    );
  });

  it('reports a payment still open, and a cancelled one leaves the order awaiting payment', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    const open = await verify(world.buyer, payment.id);
    assert.equal(open.body.payload.outcome, 'pending');
    assert.ok(open.body.payload.redirect_url);

    await finishAtGateway(payment, 'cancelled');
    const cancelled = await verify(world.buyer, payment.id);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.payload.outcome, 'closed');
    assert.equal(cancelled.body.payload.payment.status, 'cancelled');
    assert.equal(cancelled.body.payload.order.order_status, 'awaiting_payment');
    assert.equal(cancelled.body.payload.order.payment_status, 'unpaid');
    assert.equal((await notificationsOf(world.buyer.id, 'payment.failed', order.id)).length, 1);
    assert.deepEqual(await invoicesOf(order.id), []);
  });

  it('refuses an amount the buyer was not asked for (FR-24a)', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    await finishAtGateway(payment, 'succeeded', { amount: '1.00' });
    const res = await verify(world.buyer, payment.id);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'PAYMENT_MISMATCH');
    const [row] = await paymentsOf(order.id);
    assert.equal(row.status, 'failed');
    assert.equal(row.provider_txn_id, null);
    assert.deepEqual(row.raw_verification.refused, ['amount']);
    const state = await orderState(order.id);
    assert.equal(state.order_status, 'awaiting_payment');
    assert.equal(state.payment_status, 'unpaid');
  });

  it("is the buyer's alone; anyone else gets 404", async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    for (const user of [world.farmer, world.otherBuyer, reconciler]) {
      const res = await verify(user, payment.id);
      assert.equal(res.status, 404);
      assert.equal(res.body.code, 'PAYMENT_NOT_FOUND');
    }
    assert.equal((await verify(world.buyer, randomUUID())).status, 404);
    assert.equal((await verify(world.buyer, 'nope')).status, 422);
  });
});

describe('decision 5 an extra charge after an approved excess', () => {
  it('charges only the difference and keeps the order paid', async () => {
    const order = await ready();
    const first = await startPaid(world, order.id);
    await finishAtGateway(first, 'succeeded');
    assert.equal((await verify(world.buyer, first.id)).status, 200);
    const version = await raiseTotal(order.id, '75.50');

    const res = await startPayment(world.buyer, order.id, {
      ...(await payBody(world, order.id)),
      snapshot_version: version,
    });
    assert.equal(res.status, 201);
    const extra = res.body.payload.payment;
    assert.equal(extra.amount, '75.50');
    assert.equal(extra.attempt_no, 2);
    assert.equal((await orderState(order.id)).payment_status, 'paid');

    await finishAtGateway(extra, 'succeeded');
    const verified = await verify(world.buyer, extra.id);
    assert.equal(verified.body.payload.outcome, 'applied');
    assert.equal(verified.body.payload.order.order_status, 'confirmed');
    assert.equal(verified.body.payload.order.payment_status, 'paid');
    const documents = (await invoicesOf(order.id)).filter((row) => row.payment_id === extra.id);
    assert.equal(documents.length, 2);
    assert.equal(documents[0].amounts.amount_paid, '75.50');
    assert.equal(documents[0].amounts.paid_before, first.amount);

    // Nothing more is owed.
    const more = await startPayment(world.buyer, order.id, {
      ...(await payBody(world, order.id)),
      snapshot_version: version,
    });
    assert.equal(more.status, 409);
    assert.equal(more.body.code, 'ALREADY_PAID');
  });
});

describe("FR-21b, FR-40g GET /orders/:id/payments", () => {
  it("shows the buyer their attempts without raw gateway data; others get 404", async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    await finishAtGateway(payment, 'succeeded');
    await verify(world.buyer, payment.id);

    const mine = await as(world.buyer, 'get', `/orders/${order.id}/payments`);
    assert.equal(mine.status, 200);
    assert.equal(mine.body.payload.pagination.total, 1);
    assert.equal(mine.body.payload.items[0].id, payment.id);
    assert.equal('raw_verification' in mine.body.payload.items[0], false);

    // An administrator without `reconciliation` is treated like anyone else.
    for (const user of [world.farmer, world.otherBuyer, refundsAdmin, operator]) {
      const res = await as(user, 'get', `/orders/${order.id}/payments`);
      assert.equal(res.status, 404, `${res.status}`);
      assert.equal(res.body.code, 'ORDER_NOT_FOUND');
    }
  });

  it('shows reconciliation staff what the gateway said', async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    await finishAtGateway(payment, 'succeeded');
    await verify(world.buyer, payment.id);
    const res = await as(reconciler, 'get', `/orders/${order.id}/payments?limit=5`);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.items[0].raw_verification.provider.gateway, 'fake');
    assert.equal(res.body.payload.pagination.limit, 5);
    assert.equal((await as(reconciler, 'get', `/orders/${randomUUID()}/payments`)).status, 404);
    assert.equal((await as(reconciler, 'get', `/orders/${order.id}/payments?limit=500`)).status, 422);
  });
});

describe('decision 3 the fake gateway page (fake gateway only)', () => {
  it("lets the paying buyer finish; anyone else finds nothing", async () => {
    const order = await ready();
    const payment = await startPaid(world, order.id);
    const path = `/fake-gateway/sessions/${payment.merchant_ref}/complete`;

    const stranger = await as(world.otherBuyer, 'post', path).send({ outcome: 'success' });
    assert.equal(stranger.status, 404);
    const invalid = await as(world.buyer, 'post', path).send({ outcome: 'maybe' });
    assert.equal(invalid.status, 422);

    const res = await as(world.buyer, 'post', path).send({ outcome: 'success' });
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.status, 'succeeded');
    assert.equal(res.body.payload.webhook.path, '/api/v1/payments/webhooks/fake');
    // Nothing changes on the order until the server asks the gateway.
    assert.equal((await orderState(order.id)).payment_status, 'pending');

    setPaymentGateway(null);
    const off = await as(world.buyer, 'post', path).send({ outcome: 'failure' });
    assert.equal(off.status, 404);
  });
});
