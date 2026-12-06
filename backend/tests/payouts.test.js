// Step 20. FR-31b, FR-31d, FR-31e, FR-31g, FR-31h, FR-32a to FR-32f, FR-25e, FR-30h, FR-40g,
// FR-3h: statements and the manual record of payouts.
//
// Orders, settlements, payouts and the rows they reference stay on the database; accounts are
// retired. Buyers' payments go to the fake gateway; payouts call nothing.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { setUpOrderParties } from './helpers/orders.js';
import { setListingStock } from './helpers/payments.js';
import { createRefund, noticesFor, refundAction, refundBody } from './helpers/refunds.js';
import { createPartner } from './helpers/shipments.js';
import { deliveredOrder, raised, resolve, settlementsOf } from './helpers/complaints.js';
import {
  createPayout,
  currentSettlement,
  findInPages,
  minus,
  orderSettlement,
  paidBody,
  payoutAction,
  payoutsOf,
  settledOrder,
  verifiedMethod,
} from './helpers/payouts.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { resetFakeGateway } from '../src/services/fakePaymentGateway.js';

const cleanup = createCleanup();
const keep = createCleanup();

let world;
let listing;
let operator;
let refundsAdmin;
let payoutAdmin;
let secondPayoutAdmin;
let partner;

const settled = (options) => settledOrder(world, listing, operator, partner, options);

const ok = (res, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body.payload;
};

const refused = (res, status, code) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  assert.equal(res.body.code, code, JSON.stringify(res.body));
};

const pay = (settlement, amount = settlement.net_payable, extra = {}, admin = payoutAdmin) =>
  createPayout(admin, { settlement_id: settlement.id, amount, ...extra });

const act = (payoutId, action, body) => payoutAction(payoutAdmin, payoutId, action, body);

const started = async (payoutId) => ok(await act(payoutId, 'start-processing'));

const paidOut = async (payoutId) => {
  await started(payoutId);
  return ok(await act(payoutId, 'mark-paid', paidBody()));
};

const paymentOf = async (orderId) => {
  const [row] = await query(
    `SELECT id FROM payments WHERE order_id = $1 AND status = 'succeeded' LIMIT 1`,
    [orderId],
  );
  return row.id;
};

const productRefund = async (orderId, amount = '10.00') =>
  ok(
    await createRefund(
      refundsAdmin,
      refundBody(await paymentOf(orderId), { amount, affects_product_value: true }),
    ),
    201,
  );

const processRefund = async (refundId) => {
  ok(await refundAction(refundsAdmin, refundId, 'approve'));
  ok(await refundAction(refundsAdmin, refundId, 'process'));
};

const noticeCount = async (type, payoutId) =>
  (await noticesFor(world.farmer.id, type, 'payout', payoutId)).length;

const payoutHistory = (orderId) =>
  query(
    `SELECT from_value, to_value FROM order_status_history
      WHERE order_id = $1 AND status_kind = 'payout' ORDER BY id`,
    [orderId],
  );

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  listing = await world.liveListing({ available_quantity: '1000' });
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  refundsAdmin = await createAdmin(['refunds']);
  payoutAdmin = await createAdmin(['payouts']);
  secondPayoutAdmin = await createAdmin(['payouts']);
  partner = await createPartner(operator);
  await resetRateLimits();
  await verifiedMethod(world.farmer, payoutAdmin);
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

describe('FR-31d, FR-31h, FR-32e reading statements', () => {
  it('is the order’s farmer’s and payout staff’s; anyone else gets 404', async () => {
    const { order, settlement } = await settled();
    for (const user of [world.buyer, world.otherBuyer, world.otherFarmer, refundsAdmin, operator]) {
      refused(await orderSettlement(user, order.id), 404, 'SETTLEMENT_NOT_FOUND');
    }
    assert.equal((await orderSettlement(world.farmer, randomUUID())).status, 404);
    assert.equal((await orderSettlement(payoutAdmin, randomUUID())).status, 404);
    assert.equal((await orderSettlement(world.farmer, 'nope')).status, 422);

    for (const user of [world.farmer, payoutAdmin]) {
      const statement = ok(await orderSettlement(user, order.id));
      assert.equal(statement.id, settlement.id);
      assert.equal(statement.net_payable, settlement.net_payable);
      assert.equal(statement.outstanding, settlement.net_payable);
      assert.equal(statement.paid_total, '0.00');
      assert.deepEqual(statement.payouts, []);
      // FR-31e: nothing is taken for transport.
      assert.equal(
        Object.keys(statement).some((key) => /transport|delivery/.test(key)),
        false,
      );
    }
  });

  it('lists eligible, held and due statements for payout staff only', async () => {
    const { order, settlement } = await settled();
    for (const user of [world.farmer, world.buyer, refundsAdmin]) {
      assert.equal((await as(user, 'get', '/admin/settlements')).status, 403);
    }
    assert.equal((await as(payoutAdmin, 'get', '/admin/settlements?status=x')).status, 422);
    const find = (view) =>
      findInPages(payoutAdmin, `/admin/settlements?status=${view}`, (s) => s.id === settlement.id);

    const due = await find('due');
    assert.equal(due.payout_method_status, 'verified');
    assert.ok(await find('eligible'));
    assert.equal(await find('held'), null);

    await productRefund(order.id);
    assert.equal((await find('held')).hold_reason, 'refund_pending');
    assert.equal(await find('due'), null);
  });
});

describe('FR-32a, FR-32d creating a payout', () => {
  it('is for payout staff and validates the body', async () => {
    const { settlement } = await settled();
    const body = { settlement_id: settlement.id, amount: '1.00' };
    for (const user of [world.farmer, world.buyer, refundsAdmin, operator]) {
      assert.equal((await createPayout(user, body)).status, 403);
      assert.equal((await as(user, 'get', '/admin/payouts')).status, 403);
      for (const action of ['start-processing', 'mark-paid', 'mark-failed', 'reverse']) {
        assert.equal((await payoutAction(user, randomUUID(), action)).status, 403);
      }
    }
    const cases = [
      [{ ...body, settlement_id: 'x' }, 'settlement_id'],
      [{ ...body, amount: 5 }, 'amount'],
      [{ ...body, amount: '0' }, 'amount'],
      [{ ...body, amount: '1.001' }, 'amount'],
      [{ ...body, reason: 'test_reason' }, 'reason'],
      [{ ...body, retry_of_id: randomUUID() }, 'reason'],
      [{ ...body, retry_of_id: 'x', reason: 'test_reason' }, 'retry_of_id'],
    ];
    for (const [input, field] of cases) {
      const res = await createPayout(payoutAdmin, input);
      assert.equal(res.status, 422, JSON.stringify(input));
      assert.ok(res.body.errors.some((error) => error.field === field), field);
    }
    refused(
      await createPayout(payoutAdmin, { ...body, settlement_id: randomUUID() }),
      404,
      'SETTLEMENT_NOT_FOUND',
    );
    assert.equal((await act(randomUUID(), 'start-processing')).status, 404);
    assert.equal((await act(randomUUID(), 'mark-paid', paidBody())).status, 404);
    assert.equal((await act(randomUUID(), 'mark-failed', { reason: 'test_r' })).status, 404);
    assert.equal((await act(randomUUID(), 'reverse', { reason: 'test_r' })).status, 404);
  });

  it('needs a verified method and stays within the net payable', async () => {
    const { order, settlement } = await settled();
    const [method] = await query(
      `UPDATE payout_methods SET status = 'pending_verification'
        WHERE farmer_id = $1 AND status = 'verified' RETURNING id`,
      [world.farmer.id],
    );
    try {
      refused(await pay(settlement), 409, 'PAYOUT_METHOD_NOT_VERIFIED');
    } finally {
      await query(`UPDATE payout_methods SET status = 'verified' WHERE id = $1`, [method.id]);
    }
    const above = await minus(settlement.net_payable, '-0.01');
    refused(await pay(settlement, above), 422, 'PAYOUT_ABOVE_NET_PAYABLE');
    assert.deepEqual(await payoutsOf(order.id), []);

    const payout = ok(await pay(settlement), 201);
    assert.equal(payout.status, 'pending');
    assert.equal(payout.channel, 'mfs');
    assert.equal(payout.payout_method_id, method.id);
    assert.equal(await noticeCount('payout.pending', payout.id), 1);
    const [audit] = await query(
      `SELECT actor_id, action FROM audit_entries WHERE entity_type = 'payout' AND entity_id = $1`,
      [payout.id],
    );
    assert.deepEqual(audit, { actor_id: payoutAdmin.id, action: 'payout.create' });
  });

  it('two administrators at once make one payout', async () => {
    for (const amount of [null, '1.00']) {
      const { order, settlement } = await settled();
      const results = await Promise.all(
        [payoutAdmin, secondPayoutAdmin].map((admin) =>
          pay(settlement, amount ?? settlement.net_payable, {}, admin),
        ),
      );
      assert.deepEqual(results.map((res) => res.status).sort(), [201, 409]);
      assert.equal(
        results.find((res) => res.status === 409).body.code,
        'PAYOUT_ALREADY_OPEN',
      );
      assert.equal((await payoutsOf(order.id)).length, 1);
    }
  });
});

describe('FR-32b, FR-32f the life of a payout', () => {
  it('goes pending, processing, paid; mark-paid twice gives one result', async () => {
    const { order, settlement } = await settled();
    const { id } = ok(await pay(settlement), 201);
    refused(await act(id, 'mark-paid', paidBody()), 409, 'PAYOUT_NOT_PROCESSING');
    refused(await act(id, 'reverse', { reason: 'test_reason' }), 409, 'PAYOUT_NOT_PAID');
    await started(id);
    refused(await act(id, 'start-processing'), 409, 'PAYOUT_NOT_PENDING');

    assert.equal((await act(id, 'mark-paid', { paid_on: '2026-01-15' })).status, 422);
    assert.equal((await act(id, 'mark-paid', { reference: 'test_ref' })).status, 422);
    assert.equal((await act(id, 'mark-paid', paidBody({ paid_on: '2026-02-30' }))).status, 422);
    refused(
      await act(id, 'mark-paid', paidBody({ paid_on: '2099-01-01' })),
      422,
      'PAID_ON_IN_FUTURE',
    );

    const results = await Promise.all([
      act(id, 'mark-paid', paidBody()),
      act(id, 'mark-paid', paidBody()),
    ]);
    assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
    const [row] = await payoutsOf(order.id);
    assert.equal(row.status, 'paid');
    assert.equal(row.paid_on, '2026-01-15');
    assert.equal(row.reference, results.find((res) => res.status === 200).body.payload.reference);
    assert.deepEqual(await payoutHistory(order.id), [
      { from_value: null, to_value: 'pending' },
      { from_value: 'pending', to_value: 'processing' },
      { from_value: 'processing', to_value: 'paid' },
    ]);
    assert.equal(await noticeCount('payout.processing', id), 1);
    assert.equal(await noticeCount('payout.paid', id), 1);
    const [state] = await query('SELECT payout_state FROM orders WHERE id = $1', [order.id]);
    assert.equal(state.payout_state, 'paid');
    refused(await pay(settlement, '0.01'), 422, 'PAYOUT_ABOVE_NET_PAYABLE');
    refused(await act(id, 'mark-failed', { reason: 'test_reason' }), 409, 'PAYOUT_NOT_OPEN');

    // FR-31c: the buyer's timeline says nothing of payouts.
    const kinds = async (user) =>
      ok(await as(user, 'get', `/orders/${order.id}/history?limit=100`)).items.map(
        (item) => item.status_kind,
      );
    assert.equal((await kinds(world.buyer)).includes('payout'), false);
    assert.equal((await kinds(world.farmer)).includes('payout'), true);
  });

  it('FR-32c a retry needs retry_of_id and a reason, and every attempt stays', async () => {
    const { order, settlement } = await settled();
    const first = ok(await pay(settlement), 201);
    assert.equal((await act(first.id, 'mark-failed', {})).status, 422);
    ok(await act(first.id, 'mark-failed', { reason: 'test_reason wrong number' }));

    refused(await pay(settlement), 409, 'PAYOUT_RETRY_REQUIRED');
    assert.equal((await pay(settlement, '1.00', { retry_of_id: first.id })).status, 422);
    const retry = { retry_of_id: first.id, reason: 'test_reason corrected' };
    refused(
      await pay(settlement, '1.00', { ...retry, retry_of_id: randomUUID() }),
      422,
      'PAYOUT_RETRY_UNKNOWN',
    );
    const second = ok(await pay(settlement, settlement.net_payable, retry), 201);
    assert.equal(second.attempt_no, 2);
    assert.equal(second.retry_of_id, first.id);

    await paidOut(second.id);
    refused(await pay(settlement, '1.00', retry), 409, 'PAYOUT_ALREADY_RETRIED');
    assert.equal((await act(second.id, 'reverse', {})).status, 422);
    ok(await act(second.id, 'reverse', { reason: 'test_reason bank returned it' }));
    refused(await pay(settlement), 409, 'PAYOUT_RETRY_REQUIRED');
    const third = ok(
      await pay(settlement, settlement.net_payable, { ...retry, retry_of_id: second.id }),
      201,
    );
    assert.equal(third.attempt_no, 3);
    assert.deepEqual(
      (await payoutsOf(order.id)).map((row) => row.status),
      ['failed', 'reversed', 'pending'],
    );
    assert.equal(await noticeCount('payout.failed', first.id), 1);
    assert.equal(await noticeCount('payout.reversed', second.id), 1);
  });

  it('FR-31b is not started once the farmer has changed accounts', async () => {
    const { settlement } = await settled();
    const { id } = ok(await pay(settlement), 201);
    await verifiedMethod(world.farmer, payoutAdmin);
    refused(await act(id, 'start-processing'), 409, 'PAYOUT_METHOD_NOT_VERIFIED');
    ok(await act(id, 'mark-failed', { reason: 'test_reason account changed' }));
  });
});

describe('FR-32d the cap across statement versions', () => {
  it('counts every payout of the order against the current net payable', async () => {
    const { order, settlement } = await settled();
    const half = await minus(settlement.net_payable, '50.00');
    const first = ok(await pay(settlement, half), 201);
    await paidOut(first.id);

    await processRefund((await productRefund(order.id, '20.00')).id);
    const next = await currentSettlement(order.id);
    assert.equal(next.version, 2);
    assert.equal(next.net_payable, await minus(settlement.net_payable, '20.00'));

    refused(await pay(settlement, '1.00'), 409, 'SETTLEMENT_NOT_CURRENT');
    // Version 2 has no payout of its own, so only the order-wide count refuses these.
    refused(await pay(next, next.net_payable), 422, 'PAYOUT_ABOVE_NET_PAYABLE');
    refused(await pay(next, '30.01'), 422, 'PAYOUT_ABOVE_NET_PAYABLE');
    const second = ok(await pay(next, '30.00'), 201);
    await paidOut(second.id);

    const statement = ok(await orderSettlement(world.farmer, order.id));
    assert.equal(statement.paid_total, next.net_payable);
    assert.equal(statement.outstanding, '0.00');
    assert.deepEqual(
      statement.payouts.map((payout) => payout.settlement_version),
      [1, 2],
    );
  });

  it('is checked again before a pending payout is started', async () => {
    const { order, settlement } = await settled();
    const { id } = ok(await pay(settlement), 201);
    await processRefund((await productRefund(order.id)).id);
    refused(await act(id, 'start-processing'), 409, 'PAYOUT_ABOVE_NET_PAYABLE');
    assert.equal((await payoutsOf(order.id))[0].status, 'pending');
  });

  it('records a transfer already under way and asks staff to recover the excess', async () => {
    const { order, settlement } = await settled();
    const { id } = ok(await pay(settlement), 201);
    await started(id);
    await processRefund((await productRefund(order.id)).id);
    ok(await act(id, 'mark-paid', paidBody()));
    const next = await currentSettlement(order.id);
    const [notice] = await noticesFor(
      payoutAdmin.id,
      'settlement.recovery_needed',
      'settlement',
      next.id,
    );
    assert.equal(notice.params.payout_id, id);
    assert.equal(notice.params.paid_out, settlement.net_payable);
  });
});

describe('FR-25e, FR-30h, FR-31g holds', () => {
  it('a product-value refund holds the statement until it is decided', async () => {
    const { order, settlement } = await settled();
    const pending = ok(await pay(settlement, '5.00'), 201);
    const refund = await productRefund(order.id);

    refused(await act(pending.id, 'start-processing'), 409, 'SETTLEMENT_HELD');
    assert.equal((await payoutsOf(order.id))[0].status, 'pending');
    ok(await act(pending.id, 'mark-failed', { reason: 'test_reason held' }));
    const retry = { retry_of_id: pending.id, reason: 'test_reason again' };
    refused(await pay(settlement, '5.00', retry), 409, 'SETTLEMENT_HELD');
    ok(await refundAction(refundsAdmin, refund.id, 'approve'));
    refused(await pay(settlement, '5.00', retry), 409, 'SETTLEMENT_HELD');

    ok(await refundAction(refundsAdmin, refund.id, 'process'));
    ok(await pay(await currentSettlement(order.id), '5.00', retry), 201);
  });

  it('an open complaint holds the payout until it is resolved', async () => {
    const order = await deliveredOrder(world, listing, operator, partner);
    const complaint = await raised(world, order.id);
    // While the complaint is open there is no statement, so there is nothing to pay.
    assert.deepEqual(await settlementsOf(order.id), []);
    ok(await resolve(refundsAdmin, complaint.id, { outcome: 'partial_refund', amount: '10.00',
      affects_product_value: true }));
    const held = await currentSettlement(order.id);
    assert.equal(held.hold_reason, 'refund_pending');
    refused(await pay(held), 409, 'SETTLEMENT_HELD');
  });

  it('asks the complaints themselves, whatever the statement’s flag says', async () => {
    const { order, settlement } = await settled();
    // No endpoint opens a complaint after acceptance; the payout must not rely on that.
    const [complaint] = await query(
      `INSERT INTO complaints (order_id, buyer_id, type, description)
       VALUES ($1, $2, 'damage', 'test_complaint late') RETURNING id`,
      [order.id, world.buyer.id],
    );
    assert.equal((await currentSettlement(order.id)).eligibility, 'eligible');
    refused(await pay(settlement), 409, 'SETTLEMENT_HELD');
    assert.deepEqual(await payoutsOf(order.id), []);

    ok(await resolve(refundsAdmin, complaint.id, { outcome: 'rejected' }));
    ok(await pay(settlement), 201);
  });

  it('FR-28f, FR-31d a pickup shortage lowers the product value once', async () => {
    const { order, settlement } = await settled({ actualQuantity: '10' });
    const [row] = await settlementsOf(order.id);
    assert.equal(row.quantity_basis, 'actual');
    assert.equal(row.refunds_deducted, '0.00');
    // The shortage refund is not paid back yet, and still holds nothing.
    assert.equal(settlement.eligibility, 'eligible');
    const [refund] = await query(
      `SELECT id FROM refunds WHERE order_id = $1 AND category = 'shortage'`,
      [order.id],
    );
    await processRefund(refund.id);
    const after = await currentSettlement(order.id);
    assert.equal(after.net_payable, settlement.net_payable);
    ok(await pay(after), 201);
  });
});

describe('FR-32e, FR-35a, FR-40g payout history', () => {
  it('shows a farmer their own payouts only, also after verification was withdrawn', async () => {
    const { order, settlement } = await settled();
    const { id } = ok(await pay(settlement), 201);
    await paidOut(id);

    const mine = (item) => item.id === id;
    assert.ok(await findInPages(world.farmer, '/farmers/me/payouts', mine));
    assert.equal(await findInPages(world.otherFarmer, '/farmers/me/payouts', mine), null);
    assert.equal((await as(world.buyer, 'get', '/farmers/me/payouts')).status, 403);
    assert.equal((await as(world.farmer, 'get', '/farmers/me/payouts?limit=0')).status, 422);

    await query(`UPDATE users SET role = 'general_user' WHERE id = $1`, [world.farmer.id]);
    try {
      const own = await findInPages(world.farmer, '/farmers/me/payouts', mine);
      assert.equal(own.order_id, order.id);
      assert.equal(own.recorded_by, undefined);
      assert.equal(ok(await orderSettlement(world.farmer, order.id)).paid_total, own.amount);
    } finally {
      await query(`UPDATE users SET role = 'farmer' WHERE id = $1`, [world.farmer.id]);
    }

    const listed = ok(await as(payoutAdmin, 'get', `/admin/payouts?order_id=${order.id}`));
    assert.deepEqual(
      listed.items.map((item) => item.id),
      [id],
    );
    assert.equal(listed.pagination.total, 1);
    assert.equal((await as(payoutAdmin, 'get', '/admin/payouts?status=x')).status, 422);
  });
});
