// Step 17. FR-22b, FR-22c, FR-22f, FR-17f, FR-14, FR-25a, FR-36h, FR-2f, decision 14, decision 19:
// cancellation requests after payment, the administrators' decisions, and staff cancelling a
// restricted user's paid order.
//
// Orders, payments, refunds, requests, history and audit entries stay on the database with what
// they reference; accounts are retired. No real provider is called (setupEnv.js).
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { auditOf, fieldsIn } from './helpers/admin.js';
import { REASON, createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import {
  historyOf,
  listingStock,
  orderBody,
  placeOrder,
  reservationsOf,
  setUpOrderParties,
} from './helpers/orders.js';
import { money } from './helpers/delivery.js';
import { setListingStock } from './helpers/payments.js';
import {
  cancellationRequestsOf,
  decide,
  moneyState,
  noticesFor,
  paidOrder,
  refundsOf,
  requestCancellation,
  setDeliveryStatus,
} from './helpers/refunds.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { resetFakeGateway } from '../src/services/fakePaymentGateway.js';

const cleanup = createCleanup();
const keep = createCleanup();

let world;
let listing;
let operator;
let refundsAdmin;
let otherAdmin;
let userAdmin;

const paid = (overrides) => paidOrder(world, listing, operator, overrides);

const approveBody = (overrides = {}) => ({
  refund_amount: '100.00',
  note: 'test_reason approved by policy',
  ...overrides,
});

const requestOn = async (user, orderId) => {
  const res = await requestCancellation(user, orderId);
  assert.equal(res.status, 201);
  return res.body.payload.cancellation_request;
};

// Stock is numeric(14,3) text; the sum is done in SQL.
const plusStock = async (stock, quantity) => {
  const [row] = await query('SELECT ($1::numeric + $2::numeric)::numeric(14,3)::text AS v', [
    stock,
    quantity,
  ]);
  return row.v;
};

const setStatus = (userId, status) =>
  query('UPDATE users SET account_status = $2 WHERE id = $1', [userId, status]);

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  listing = await world.liveListing({ available_quantity: '1000' });
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  refundsAdmin = await createAdmin(['refunds']);
  otherAdmin = await createAdmin(['reports']);
  userAdmin = await createAdmin(['user_management']);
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

describe('FR-22b a party asks to cancel a paid order', () => {
  it('needs a reason; outsiders and unknown orders get 404', async () => {
    const { order } = await paid();

    const noReason = await requestCancellation(world.buyer, order.id, {});
    assert.equal(noReason.status, 422);
    assert.deepEqual(fieldsIn(noReason), ['reason']);
    const badId = await requestCancellation(world.buyer, 'not-an-id');
    assert.equal(badId.status, 422);

    // FR-40g: another buyer or farmer finds nothing.
    assert.equal((await requestCancellation(world.otherBuyer, order.id)).status, 404);
    assert.equal((await requestCancellation(world.otherFarmer, order.id)).status, 404);
    assert.equal((await requestCancellation(world.buyer, randomUUID())).status, 404);
    assert.equal((await moneyState(order.id)).order_status, 'confirmed');
  });

  it('sends an unpaid order to the direct cancel', async () => {
    const order = await placeOrder(world.buyer, orderBody(listing.id, world.buyerAddressId));
    const res = await requestCancellation(world.buyer, order.id);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'USE_CANCEL');
  });

  it('records the buyer’s request once and tells the farmer and refunds staff', async () => {
    const { order } = await paid();

    const res = await requestCancellation(world.buyer, order.id);
    assert.equal(res.status, 201);
    const request = res.body.payload.cancellation_request;
    assert.equal(request.status, 'pending');
    assert.equal(request.order_stage, 'confirmed');
    assert.equal(res.body.payload.order.order_status, 'cancellation_requested');
    // The money stays with the order until an administrator decides.
    assert.equal(res.body.payload.order.payment_status, 'paid');

    assert.deepEqual((await historyOf(order.id)).at(-1), {
      from_value: 'confirmed',
      to_value: 'cancellation_requested',
      actor_type: 'user',
      actor_id: world.buyer.id,
      reason: 'test_reason changed plans',
    });
    const [farmerNotice] = await noticesFor(
      world.farmer.id,
      'order.cancellation_requested',
      'order',
      order.id,
    );
    assert.equal(farmerNotice.params.requested_by, 'buyer');
    assert.equal(
      (await noticesFor(refundsAdmin.id, 'cancellation_request.created', 'cancellation_request', request.id))
        .length,
      1,
    );

    // One pending request per order (FR-22b).
    for (const user of [world.buyer, world.farmer]) {
      const again = await requestCancellation(user, order.id);
      assert.equal(again.status, 409);
      assert.equal(again.body.code, 'CANCELLATION_ALREADY_REQUESTED');
    }
    assert.equal((await cancellationRequestsOf(order.id)).length, 1);
  });

  it('lets the farmer ask, even when suspended, and hides contact details (FR-14, FR-2f)', async () => {
    const { order } = await paid();
    await setStatus(world.farmer.id, 'suspended');
    try {
      const res = await requestCancellation(world.farmer, order.id, {
        reason: 'test_reason call me on 01712345678',
      });
      assert.equal(res.status, 201);
      assert.match(res.body.message, /hidden/);
    } finally {
      await setStatus(world.farmer.id, 'active');
    }
    const [request] = await cancellationRequestsOf(order.id);
    assert.equal(request.requested_by, world.farmer.id);
    assert.doesNotMatch(request.reason, /01712345678/);
    const events = await query(
      `SELECT count(*)::int AS total FROM masking_events
        WHERE user_id = $1 AND context = 'order_note' AND source_id = $2`,
      [world.farmer.id, order.id],
    );
    assert.equal(events[0].total, 1);
    assert.equal(
      (await noticesFor(world.buyer.id, 'order.cancellation_requested', 'order', order.id)).length,
      1,
    );
  });

  it('refuses a delivered order: that is a complaint', async () => {
    const { order } = await paid();
    await setDeliveryStatus(order.id, 'delivered');
    const res = await requestCancellation(world.buyer, order.id);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'ORDER_DELIVERED');
  });
});

describe('FR-22c administrators decide', () => {
  it('needs an admin holding refunds', async () => {
    const { order } = await paid();
    const request = await requestOn(world.buyer, order.id);

    for (const user of [world.buyer, world.farmer, otherAdmin, operator]) {
      assert.equal((await as(user, 'get', '/admin/cancellation-requests')).status, 403);
      assert.equal((await decide(user, request.id, 'approve', approveBody())).status, 403);
      assert.equal((await decide(user, request.id, 'reject', { note: REASON })).status, 403);
    }
    assert.equal((await moneyState(order.id)).order_status, 'cancellation_requested');
  });

  it('validates the decision and lists the queue', async () => {
    const { order } = await paid();
    const request = await requestOn(world.buyer, order.id);

    const empty = await decide(refundsAdmin, request.id, 'approve', {});
    assert.equal(empty.status, 422);
    assert.deepEqual(fieldsIn(empty), ['note', 'refund_amount']);
    for (const amount of ['-1', '1.234', 12, 'abc']) {
      const res = await decide(refundsAdmin, request.id, 'approve', approveBody({ refund_amount: amount }));
      assert.equal(res.status, 422, `refund_amount ${amount}`);
    }
    const badFlag = await decide(
      refundsAdmin,
      request.id,
      'approve',
      approveBody({ affects_product_value: 'yes' }),
    );
    assert.equal(badFlag.status, 422);
    assert.equal((await decide(refundsAdmin, request.id, 'reject', {})).status, 422);
    assert.equal((await decide(refundsAdmin, randomUUID(), 'reject', { note: REASON })).status, 404);
    assert.equal(
      (await as(refundsAdmin, 'get', '/admin/cancellation-requests?status=open')).status,
      422,
    );

    // The queue is shared with other files: look for this request page by page.
    let found = null;
    for (let page = 1; !found; page += 1) {
      const res = await as(refundsAdmin, 'get', `/admin/cancellation-requests?limit=100&page=${page}`);
      assert.equal(res.status, 200);
      found = res.body.payload.items.find((item) => item.id === request.id);
      if (page >= res.body.payload.pagination.total_pages) {
        break;
      }
    }
    assert.ok(found);
    assert.equal(found.requested_by_role, 'buyer');
    assert.equal(found.status, 'pending');
    assert.equal(found.order_status, 'cancellation_requested');
    assert.equal(found.paid_total, found.total_payable);
  });

  it('approves: cancels the order, returns the stock and requests the refund', async () => {
    const { order, payment } = await paid({ quantity: '30' });
    const request = await requestOn(world.buyer, order.id);
    const stock = await listingStock(listing.id);

    // FR-25c: no more than was paid.
    const tooMuch = await decide(
      refundsAdmin,
      request.id,
      'approve',
      approveBody({ refund_amount: await money('$1::numeric + 0.01', [payment.amount]) }),
    );
    assert.equal(tooMuch.status, 422);
    assert.equal(tooMuch.body.code, 'REFUND_ABOVE_PAID');
    assert.equal((await cancellationRequestsOf(order.id))[0].status, 'pending');
    assert.equal((await moneyState(order.id)).order_status, 'cancellation_requested');

    const res = await decide(refundsAdmin, request.id, 'approve', approveBody());
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.order.order_status, 'cancelled');
    assert.equal(res.body.payload.cancellation_request.status, 'approved');

    const [refund] = await refundsOf(order.id);
    assert.equal(refund.status, 'requested');
    assert.equal(refund.amount, '100.00');
    assert.equal(refund.category, 'cancellation');
    assert.equal(refund.payment_id, payment.id);
    assert.equal(refund.affects_product_value, true);
    assert.equal(refund.cancellation_request_id, request.id);
    assert.equal(refund.requested_by, refundsAdmin.id);
    const [decided] = await cancellationRequestsOf(order.id);
    assert.equal(decided.refund_id, refund.id);
    assert.equal(decided.decided_by, refundsAdmin.id);

    // Before pickup the stock goes back to the listing (FR-22c).
    assert.equal(await listingStock(listing.id), await plusStock(stock, '30'));
    const [reservation] = await reservationsOf(order.id);
    assert.equal(reservation.status, 'released');
    assert.equal(reservation.release_reason, 'order_cancelled_after_payment');

    // The money goes back only when the refund is processed.
    assert.equal((await moneyState(order.id)).payment_status, 'paid');
    assert.deepEqual((await historyOf(order.id)).at(-1), {
      from_value: 'cancellation_requested',
      to_value: 'cancelled',
      actor_type: 'user',
      actor_id: refundsAdmin.id,
      reason: 'cancelled_after_payment',
    });
    const [audit] = await auditOf('cancellation_request', request.id);
    assert.equal(audit.action, 'cancellation_request.approve');
    assert.equal(audit.actor_id, refundsAdmin.id);
    assert.equal(audit.reason, 'test_reason approved by policy');
    assert.equal(audit.new_values.refund_id, refund.id);
    assert.equal(audit.new_values.restocked, true);
    for (const user of [world.buyer, world.farmer]) {
      const [notice] = await noticesFor(user.id, 'order.cancellation_approved', 'order', order.id);
      assert.equal(notice.params.refund_amount, '100.00');
    }
    assert.equal((await noticesFor(world.buyer.id, 'refund.requested', 'refund', refund.id)).length, 1);
    // The order was planned, so operations stop its delivery.
    const [logistics] = await noticesFor(operator.id, 'order.cancelled_after_payment', 'order', order.id);
    assert.equal(logistics.params.restocked, true);

    const again = await decide(refundsAdmin, request.id, 'reject', { note: REASON });
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'CANCELLATION_REQUEST_DECIDED');
  });

  it('approves with no refund, and leaves the stock with logistics after pickup', async () => {
    const { order } = await paid({ quantity: '10' });
    const request = await requestOn(world.farmer, order.id);
    await setDeliveryStatus(order.id, 'picked_up');
    const stock = await listingStock(listing.id);

    const res = await decide(refundsAdmin, request.id, 'approve', approveBody({ refund_amount: '0' }));
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.cancellation_request.refund_id, null);
    assert.deepEqual(await refundsOf(order.id), []);
    assert.equal(await listingStock(listing.id), stock);
    assert.equal((await reservationsOf(order.id))[0].status, 'consumed');
    const [logistics] = await noticesFor(operator.id, 'order.cancelled_after_payment', 'order', order.id);
    assert.equal(logistics.params.restocked, false);
    assert.equal(logistics.params.delivery_status, 'picked_up');
  });

  it('rejects: the order goes back to where it was', async () => {
    const { order } = await paid();
    const request = await requestOn(world.buyer, order.id);

    const res = await decide(refundsAdmin, request.id, 'reject', { note: 'test_reason too late' });
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.order.order_status, 'confirmed');
    assert.equal(res.body.payload.cancellation_request.status, 'rejected');
    assert.equal(res.body.payload.cancellation_request.decision_note, 'test_reason too late');
    assert.equal((await reservationsOf(order.id))[0].status, 'consumed');
    assert.deepEqual(await refundsOf(order.id), []);
    assert.deepEqual((await historyOf(order.id)).at(-1), {
      from_value: 'cancellation_requested',
      to_value: 'confirmed',
      actor_type: 'user',
      actor_id: refundsAdmin.id,
      reason: 'cancellation_rejected',
    });
    const [audit] = await auditOf('cancellation_request', request.id);
    assert.equal(audit.action, 'cancellation_request.reject');
    for (const user of [world.buyer, world.farmer]) {
      assert.equal(
        (await noticesFor(user.id, 'order.cancellation_rejected', 'order', order.id)).length,
        1,
      );
    }

    // A new request may follow the rejected one.
    assert.equal((await requestCancellation(world.buyer, order.id)).status, 201);
  });

  it('decides a request exactly once when two administrators act at once', async () => {
    const { order } = await paid({ quantity: '15' });
    const request = await requestOn(world.buyer, order.id);
    const stock = await listingStock(listing.id);
    const secondAdmin = await createAdmin(['refunds']);

    const results = await Promise.all([
      decide(refundsAdmin, request.id, 'approve', approveBody()),
      decide(secondAdmin, request.id, 'approve', approveBody()),
      decide(secondAdmin, request.id, 'reject', { note: REASON }),
    ]);
    const statuses = results.map((res) => res.status).sort();
    assert.deepEqual(statuses, [200, 409, 409]);
    for (const res of results.filter((r) => r.status === 409)) {
      assert.equal(res.body.code, 'CANCELLATION_REQUEST_DECIDED');
    }
    const [decided] = await cancellationRequestsOf(order.id);
    const refunds = await refundsOf(order.id);
    if (decided.status === 'approved') {
      assert.equal(refunds.length, 1);
      assert.equal(await listingStock(listing.id), await plusStock(stock, '15'));
    } else {
      assert.equal(refunds.length, 0);
      assert.equal(await listingStock(listing.id), stock);
    }
    assert.equal(
      (await historyOf(order.id)).filter((row) => row.from_value === 'cancellation_requested')
        .length,
      1,
    );
  });
});

describe('FR-2f, FR-36e staff cancel a restricted user’s paid order', () => {
  const staffCancel = (body) => (orderId) =>
    as(userAdmin, 'post', `/admin/orders/${orderId}/cancel`).send(body);

  it('needs the refund amount, then cancels with an approved request and a refund', async () => {
    const { order, payment } = await paid({ quantity: '12' });
    const stock = await listingStock(listing.id);

    const notRestricted = await staffCancel({ reason: REASON, refund_amount: '0' })(order.id);
    assert.equal(notRestricted.status, 409);
    assert.equal(notRestricted.body.code, 'PARTY_NOT_RESTRICTED');

    await setStatus(world.buyer.id, 'banned');
    try {
      const noAmount = await staffCancel({ reason: REASON })(order.id);
      assert.equal(noAmount.status, 422);
      assert.equal(noAmount.body.code, 'REFUND_AMOUNT_REQUIRED');
      const badAmount = await staffCancel({ reason: REASON, refund_amount: '-5' })(order.id);
      assert.equal(badAmount.status, 422);
      assert.deepEqual(fieldsIn(badAmount), ['refund_amount']);

      const res = await staffCancel({ reason: REASON, refund_amount: payment.amount })(order.id);
      assert.equal(res.status, 200);
      assert.equal(res.body.payload.order_status, 'cancelled');
    } finally {
      await setStatus(world.buyer.id, 'active');
    }

    const [request] = await cancellationRequestsOf(order.id);
    assert.equal(request.status, 'approved');
    assert.equal(request.requested_by, userAdmin.id);
    assert.equal(request.decided_by, userAdmin.id);
    const [refund] = await refundsOf(order.id);
    assert.equal(refund.amount, payment.amount);
    assert.equal(refund.status, 'requested');
    assert.equal(refund.cancellation_request_id, request.id);
    assert.equal(request.refund_id, refund.id);
    assert.equal(await listingStock(listing.id), await plusStock(stock, '12'));
    const [audit] = (await auditOf('order', order.id)).filter((row) => row.action === 'order.cancel');
    assert.equal(audit.reason, REASON);
    assert.equal(audit.new_values.refund_id, refund.id);
    for (const user of [world.buyer, world.farmer]) {
      const [notice] = await noticesFor(user.id, 'order.cancelled', 'order', order.id);
      assert.equal(notice.params.cancelled_by, 'staff');
    }
  });
});
