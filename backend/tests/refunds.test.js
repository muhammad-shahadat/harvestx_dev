// Step 17. FR-25a to FR-25e, FR-24d, FR-31d, FR-36h, FR-37a, FR-40g, decision 14: refunds through
// the fake gateway, from request to processed or failed, within the cap of each payment.
//
// Orders, payments, refunds, settlements, history and audit entries stay on the database with what
// they reference; accounts are retired. No real provider is called (setupEnv.js).
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { auditOf, fieldsIn } from './helpers/admin.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { setUpOrderParties } from './helpers/orders.js';
import { endPaymentPeriod, money } from './helpers/delivery.js';
import {
  finishAtGateway,
  paymentsOf,
  readyOrder,
  setListingStock,
  startPaid,
  verify,
} from './helpers/payments.js';
import {
  createRefund,
  historyOfKind,
  moneyState,
  noticesFor,
  paidOrder,
  refundAction,
  refundBody,
  refundsOf,
} from './helpers/refunds.js';
import { runExpireUnpaidOrdersJob } from '../src/jobs/expireUnpaidOrdersJob.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import {
  resetFakeGateway,
  setFakeGatewayUnavailable,
  setFakeRefundsDeclined,
} from '../src/services/fakePaymentGateway.js';

const cleanup = createCleanup();
const keep = createCleanup();

let world;
let listing;
let operator;
let refundsAdmin;
let otherAdmin;
let payoutsAdmin;

const paid = (overrides) => paidOrder(world, listing, operator, overrides);

// Creates and approves a refund; returns its id.
const approvedRefund = async (paymentId, overrides) => {
  const created = await createRefund(refundsAdmin, refundBody(paymentId, overrides));
  assert.equal(created.status, 201);
  const approved = await refundAction(refundsAdmin, created.body.payload.id, 'approve');
  assert.equal(approved.status, 200);
  return created.body.payload.id;
};

const fakeRefundAnswers = (refundId) =>
  query(
    `SELECT new_values FROM audit_entries
      WHERE entity_type = 'refund' AND entity_id = $1 AND action = 'fake_gateway.refund'`,
    [refundId],
  );

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  listing = await world.liveListing({ available_quantity: '1000' });
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  refundsAdmin = await createAdmin(['refunds']);
  otherAdmin = await createAdmin(['reconciliation']);
  payoutsAdmin = await createAdmin(['payouts']);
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

describe('FR-25a, FR-25b recording a refund', () => {
  it('needs an admin holding refunds', async () => {
    const { payment } = await paid();
    for (const user of [world.buyer, world.farmer, otherAdmin, operator]) {
      assert.equal((await createRefund(user, refundBody(payment.id))).status, 403);
      assert.equal((await as(user, 'get', '/admin/refunds')).status, 403);
      assert.equal((await refundAction(user, randomUUID(), 'approve')).status, 403);
      assert.equal((await refundAction(user, randomUUID(), 'process')).status, 403);
    }
  });

  it('validates the body; the amount is money text', async () => {
    const { payment } = await paid();
    const empty = await createRefund(refundsAdmin, {});
    assert.equal(empty.status, 422);
    assert.deepEqual(fieldsIn(empty), [
      'affects_product_value',
      'amount',
      'category',
      'payment_id',
      'reason',
    ]);
    for (const amount of ['0', '0.00', '-1', '1.234', 10, '1e3']) {
      const res = await createRefund(refundsAdmin, refundBody(payment.id, { amount }));
      assert.equal(res.status, 422, `amount ${amount}`);
      assert.deepEqual(fieldsIn(res), ['amount']);
    }
    // A cancellation refund comes only from a cancellation request; a complaint one from a
    // complaint (step 19).
    for (const category of ['cancellation', 'complaint', 'refund']) {
      const res = await createRefund(refundsAdmin, refundBody(payment.id, { category }));
      assert.equal(res.status, 422);
      assert.deepEqual(fieldsIn(res), ['category']);
    }
    const flag = await createRefund(
      refundsAdmin,
      refundBody(payment.id, { affects_product_value: 'true' }),
    );
    assert.equal(flag.status, 422);
    assert.equal((await as(refundsAdmin, 'get', '/admin/refunds?status=done')).status, 422);
    assert.equal(
      (await createRefund(refundsAdmin, refundBody(randomUUID()))).status,
      404,
    );
  });

  it('refuses a payment that took no money', async () => {
    const order = await readyOrder(world, listing, operator);
    const payment = await startPaid(world, order.id);
    const res = await createRefund(refundsAdmin, refundBody(payment.id));
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'PAYMENT_NOT_REFUNDABLE');
  });

  it('takes a refund from requested to processed and tells the buyer each time', async () => {
    const { order, payment } = await paid();

    const created = await createRefund(refundsAdmin, refundBody(payment.id, { amount: '25.50' }));
    assert.equal(created.status, 201);
    const refund = created.body.payload;
    assert.equal(refund.status, 'requested');
    assert.equal(refund.amount, '25.50');
    assert.equal(refund.order_id, order.id);
    assert.equal(refund.requested_by, refundsAdmin.id);

    // Only an approved refund is processed, and only a requested one approved.
    const early = await refundAction(refundsAdmin, refund.id, 'process');
    assert.equal(early.status, 409);
    assert.equal(early.body.code, 'REFUND_NOT_APPROVED');
    const approved = await refundAction(refundsAdmin, refund.id, 'approve', {
      reason: 'test_reason checked',
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.body.payload.status, 'approved');
    assert.equal(approved.body.payload.approved_by, refundsAdmin.id);
    const twice = await refundAction(refundsAdmin, refund.id, 'approve');
    assert.equal(twice.status, 409);
    assert.equal(twice.body.code, 'REFUND_NOT_REQUESTED');

    const processed = await refundAction(refundsAdmin, refund.id, 'process');
    assert.equal(processed.status, 200);
    assert.equal(processed.body.payload.outcome, 'processed');
    assert.equal(processed.body.payload.refund.status, 'processed');
    assert.ok(processed.body.payload.refund.provider_refund_ref);
    assert.ok(processed.body.payload.refund.processed_at);

    const state = await moneyState(order.id);
    assert.equal(state.order_status, 'confirmed');
    assert.equal(state.payment_status, 'partially_refunded');
    assert.equal(state.refund_total, '25.50');
    assert.deepEqual(
      (await historyOfKind(order.id, 'refund')).map((row) => [row.from_value, row.to_value]),
      [
        [null, 'requested'],
        ['requested', 'approved'],
        ['approved', 'processed'],
      ],
    );
    assert.deepEqual((await historyOfKind(order.id, 'payment')).at(-1), {
      from_value: 'paid',
      to_value: 'partially_refunded',
      actor_type: 'user',
      actor_id: refundsAdmin.id,
      reason: 'refund_processed',
    });
    assert.deepEqual(
      (await auditOf('refund', refund.id)).map((row) => row.action),
      ['refund.create', 'refund.approve', 'fake_gateway.refund', 'refund.process'],
    );
    for (const type of ['refund.requested', 'refund.approved', 'refund.processed']) {
      const [notice] = await noticesFor(world.buyer.id, type, 'refund', refund.id);
      assert.equal(notice.params.amount, '25.50', type);
    }
    // The farmer follows it in the history, not in notices.
    assert.deepEqual(await noticesFor(world.farmer.id, 'refund.processed', 'refund', refund.id), []);

    const again = await refundAction(refundsAdmin, refund.id, 'process');
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'REFUND_NOT_APPROVED');
  });

  it('marks the order refunded once everything paid went back', async () => {
    const { order, payment } = await paid();
    const half = await money('$1::numeric / 2', [payment.amount]);
    const rest = await money('$1::numeric - $2::numeric', [payment.amount, half]);
    for (const amount of [half, rest]) {
      const id = await approvedRefund(payment.id, { amount });
      assert.equal((await refundAction(refundsAdmin, id, 'process')).status, 200);
    }
    const state = await moneyState(order.id);
    assert.equal(state.payment_status, 'refunded');
    assert.equal(state.refund_total, payment.amount);
    assert.deepEqual(
      (await historyOfKind(order.id, 'payment')).slice(-2).map((row) => row.to_value),
      ['partially_refunded', 'refunded'],
    );
  });
});

describe('FR-25c refunds stay within the amount paid', () => {
  it('refuses more than is left on the payment', async () => {
    const { payment } = await paid();
    const tooMuch = await createRefund(
      refundsAdmin,
      refundBody(payment.id, { amount: await money('$1::numeric + 0.01', [payment.amount]) }),
    );
    assert.equal(tooMuch.status, 422);
    assert.equal(tooMuch.body.code, 'REFUND_ABOVE_PAID');
    assert.deepEqual(fieldsIn(tooMuch), ['amount']);

    // Requested and approved refunds count against the cap, not only processed ones.
    await createRefund(refundsAdmin, refundBody(payment.id, { amount: '10.00' }));
    const over = await createRefund(refundsAdmin, refundBody(payment.id, { amount: payment.amount }));
    assert.equal(over.status, 422);
    assert.match(over.body.message, new RegExp(await money('$1::numeric - 10', [payment.amount])));
  });

  it('lets only one of two parallel refunds through when both together exceed the cap', async () => {
    const { order, payment } = await paid();
    const sixty = await money('$1::numeric * 0.6', [payment.amount]);
    const secondAdmin = await createAdmin(['refunds']);

    const results = await Promise.all([
      createRefund(refundsAdmin, refundBody(payment.id, { amount: sixty })),
      createRefund(secondAdmin, refundBody(payment.id, { amount: sixty })),
      createRefund(refundsAdmin, refundBody(payment.id, { amount: sixty })),
    ]);
    assert.deepEqual(results.map((res) => res.status).sort(), [201, 422, 422]);
    const refunds = await refundsOf(order.id);
    assert.equal(refunds.length, 1);
    const [{ within }] = await query(
      `SELECT sum(r.amount) <= p.amount AS within
         FROM refunds r JOIN payments p ON p.id = r.payment_id
        WHERE r.payment_id = $1 AND r.status <> 'failed'
        GROUP BY p.amount`,
      [payment.id],
    );
    assert.equal(within, true);
  });

  it('frees the amount of a refund the gateway refused', async () => {
    const { order, payment } = await paid();
    const refused = await approvedRefund(payment.id, { amount: payment.amount });
    setFakeRefundsDeclined(true);
    const res = await refundAction(refundsAdmin, refused, 'process');
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.outcome, 'failed');
    assert.equal(res.body.payload.refund.status, 'failed');
    assert.equal(res.body.payload.refund.failure_reason, 'declined_by_provider');
    const state = await moneyState(order.id);
    assert.equal(state.payment_status, 'paid');
    assert.equal(state.refund_total, '0.00');
    assert.equal((await noticesFor(world.buyer.id, 'refund.failed', 'refund', refused)).length, 1);

    setFakeRefundsDeclined(false);
    const retry = await approvedRefund(payment.id, { amount: payment.amount });
    assert.equal((await refundAction(refundsAdmin, retry, 'process')).status, 200);
    assert.equal((await moneyState(order.id)).payment_status, 'refunded');
  });
});

describe('FR-25b processing through the gateway', () => {
  it('leaves the refund approved when the gateway cannot be reached', async () => {
    const { order, payment } = await paid();
    const id = await approvedRefund(payment.id);
    setFakeGatewayUnavailable(true);
    const res = await refundAction(refundsAdmin, id, 'process');
    assert.equal(res.status, 503);
    assert.equal(res.body.code, 'PAYMENT_GATEWAY_UNAVAILABLE');
    assert.equal((await refundsOf(order.id))[0].status, 'approved');

    setFakeGatewayUnavailable(false);
    assert.equal((await refundAction(refundsAdmin, id, 'process')).status, 200);
    assert.equal((await refundsOf(order.id))[0].status, 'processed');
  });

  it('pays a refund back once when two administrators process it at once', async () => {
    const { order, payment } = await paid();
    const id = await approvedRefund(payment.id, { amount: '40.00' });
    const secondAdmin = await createAdmin(['refunds']);

    const results = await Promise.all([
      refundAction(refundsAdmin, id, 'process'),
      refundAction(secondAdmin, id, 'process'),
    ]);
    assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
    // The gateway was asked with the refund's id, so it refunded once.
    assert.equal((await fakeRefundAnswers(id)).length, 1);
    assert.equal((await moneyState(order.id)).refund_total, '40.00');
    assert.equal(
      (await historyOfKind(order.id, 'refund')).filter((row) => row.to_value === 'processed').length,
      1,
    );
  });
});

describe('FR-24d refunding a late payment', () => {
  it('settles a late payment once it is given back in full', async () => {
    const order = await readyOrder(world, listing, operator, { quantity: '40' });
    const payment = await startPaid(world, order.id);
    await endPaymentPeriod(order.id);
    await runExpireUnpaidOrdersJob();
    await setListingStock(listing.id, '1');
    await finishAtGateway(payment, 'succeeded');
    assert.equal((await verify(world.buyer, payment.id)).body.payload.outcome, 'late');
    const [late] = await paymentsOf(order.id);

    await setListingStock(listing.id, '1000');
    const { payment: normal } = await paid();
    const wrong = await createRefund(
      refundsAdmin,
      refundBody(normal.id, { category: 'late_payment' }),
    );
    assert.equal(wrong.status, 422);
    assert.equal(wrong.body.code, 'NOT_A_LATE_PAYMENT');

    const id = await approvedRefund(late.id, { amount: late.amount, category: 'late_payment' });
    // While a refund is under way the payment cannot be reinstated (step 16).
    const reinstate = await as(refundsAdmin, 'post', `/admin/payments/${late.id}/reinstate`).send({
      reason: 'test_reason stock back',
    });
    assert.equal(reinstate.status, 409);
    assert.equal((await refundAction(refundsAdmin, id, 'process')).status, 200);

    const [after] = await paymentsOf(order.id);
    assert.equal(after.late_resolution, 'refunded');
    const state = await moneyState(order.id);
    assert.equal(state.order_status, 'expired');
    assert.equal(state.payment_status, 'refunded');
  });
});

describe('FR-25e, FR-31d, decision 14 refunds of product value', () => {
  // Step 20 writes settlements; until then a test writes the farmer's statement itself.
  const insertSettlement = async (orderId, productValue) => {
    const [row] = await query(
      `INSERT INTO settlements (order_id, version, quantity_basis, quantity, unit_price,
                                product_value, commission_rate, commission_amount, hold_reason)
       VALUES ($1, 1, 'accepted', 2, 50, $2::numeric, 0.1, ($2::numeric * 0.1)::numeric(14,2),
               'test_hold')
       RETURNING id`,
      [orderId, productValue],
    );
    return row.id;
  };

  const settlementsOf = (orderId) =>
    query(
      `SELECT version, is_current, refunds_deducted, net_payable
         FROM settlements WHERE order_id = $1 ORDER BY version`,
      [orderId],
    );

  it('writes a new settlement version with the refund deducted', async () => {
    const { order, payment } = await paid();
    await insertSettlement(order.id, '100.00');

    const id = await approvedRefund(payment.id, { amount: '30.00', affects_product_value: true });
    assert.equal((await refundAction(refundsAdmin, id, 'process')).status, 200);
    assert.deepEqual(await settlementsOf(order.id), [
      { version: 1, is_current: false, refunds_deducted: '0.00', net_payable: '90.00' },
      { version: 2, is_current: true, refunds_deducted: '30.00', net_payable: '60.00' },
    ]);
    assert.deepEqual(await noticesFor(payoutsAdmin.id, 'settlement.recovery_needed', 'order', order.id), []);

    // A refund that is not of product value leaves the farmer's statement alone.
    const other = await approvedRefund(payment.id, { amount: '5.00' });
    assert.equal((await refundAction(refundsAdmin, other, 'process')).status, 200);
    assert.equal((await settlementsOf(order.id)).length, 2);
  });

  it('tells payout staff when the farmer is owed less than nothing', async () => {
    const { order, payment } = await paid();
    await insertSettlement(order.id, '100.00');
    const id = await approvedRefund(payment.id, { amount: '150.00', affects_product_value: true });
    assert.equal((await refundAction(refundsAdmin, id, 'process')).status, 200);

    const [current] = (await settlementsOf(order.id)).filter((row) => row.is_current);
    assert.equal(current.net_payable, '-60.00');
    const notices = await query(
      `SELECT params FROM notifications
        WHERE user_id = $1 AND type = 'settlement.recovery_needed' AND entity_type = 'settlement'
          AND params ->> 'order_id' = $2`,
      [payoutsAdmin.id, order.id],
    );
    assert.equal(notices.length, 1);
    assert.equal(notices[0].params.net_payable, '-60.00');
    assert.equal(notices[0].params.paid_out, '0.00');
  });
});

describe('FR-25d, FR-40g reading refunds', () => {
  it('shows the buyer their own order’s refunds; anyone else gets 404', async () => {
    const { order, payment } = await paid();
    const id = await approvedRefund(payment.id, { amount: '12.00' });

    const res = await as(world.buyer, 'get', `/orders/${order.id}/refunds`);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.pagination.total, 1);
    const [item] = res.body.payload.items;
    assert.equal(item.id, id);
    assert.equal(item.status, 'approved');
    assert.equal(item.amount, '12.00');
    // No staff ids or internal flags.
    for (const field of ['requested_by', 'approved_by', 'affects_product_value']) {
      assert.equal(field in item, false, field);
    }

    for (const user of [world.farmer, world.otherBuyer, world.otherFarmer]) {
      const other = await as(user, 'get', `/orders/${order.id}/refunds`);
      assert.equal(other.status, 404);
      assert.equal(other.body.code, 'ORDER_NOT_FOUND');
    }
    assert.equal((await as(world.buyer, 'get', `/orders/${randomUUID()}/refunds`)).status, 404);
    assert.equal((await as(world.buyer, 'get', `/orders/${order.id}/refunds?limit=101`)).status, 422);
  });

  it('lets staff filter the refund queue', async () => {
    const { order, payment } = await paid();
    const id = await approvedRefund(payment.id, { amount: '7.00' });
    const res = await as(
      refundsAdmin,
      'get',
      `/admin/refunds?order_id=${order.id}&status=approved&category=other`,
    );
    assert.equal(res.status, 200);
    assert.deepEqual(
      res.body.payload.items.map((item) => [item.id, item.order_number, item.payment_amount]),
      [[id, res.body.payload.items[0].order_number, payment.amount]],
    );
    const none = await as(refundsAdmin, 'get', `/admin/refunds?order_id=${order.id}&status=failed`);
    assert.equal(none.body.payload.pagination.total, 0);
  });
});
