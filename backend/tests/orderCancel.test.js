// FR-22b, FR-22f, FR-20g, FR-2f, FR-36e, FR-14, decision 19: cancelling an order before payment,
// by either party or by staff for a suspended or banned user.
//
// Orders, reservations, stock movements, history, audit entries and acknowledgements stay on the
// database with what they reference (see orderResponses.test.js); accounts are retired.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { auditOf, fieldsIn } from './helpers/admin.js';
import { REASON, createAdmin, retireTestAccounts } from './helpers/staff.js';
import {
  act,
  historyOf,
  listingStock,
  movementsOf,
  notificationsOf,
  orderBody,
  orderRow,
  placeOrder,
  reservationsOf,
  setUpOrderParties,
} from './helpers/orders.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';

const cleanup = createCleanup();
const keep = createCleanup();

let world;
let listing;
let admin;

const newOrder = (overrides = {}) =>
  placeOrder(world.buyer, orderBody(listing.id, world.buyerAddressId, overrides));

const acceptedOrder = async (overrides) => {
  const order = await newOrder(overrides);
  const res = await act(world.farmer, order.id, 'accept', { policy_versions: world.versions });
  assert.equal(res.status, 200);
  return order;
};

const cancel = (user, orderId, body = {}) => act(user, orderId, 'cancel', body);

const staffCancel = (user, orderId, body = { reason: REASON }) =>
  as(user, 'post', `/admin/orders/${orderId}/cancel`).send(body);

const setStatus = (userId, status) =>
  query('UPDATE users SET account_status = $2 WHERE id = $1', [userId, status]);

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  listing = await world.liveListing({ available_quantity: '200' });
  // Audit entries will reference this admin, so it is retired, never deleted.
  admin = await createAdmin(['user_management']);
});

beforeEach(async () => {
  await resetRateLimits();
});

after(async () => {
  try {
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-22b cancelling before payment', () => {
  it('lets the buyer withdraw a request; outsiders see nothing', async () => {
    const order = await newOrder();

    assert.equal((await cancel(world.otherBuyer, order.id)).status, 404);
    assert.equal((await cancel(world.otherFarmer, order.id)).status, 404);
    assert.equal((await cancel(world.buyer, randomUUID())).status, 404);
    const tooLong = await cancel(world.buyer, order.id, { reason: 'x'.repeat(501) });
    assert.equal(tooLong.status, 422);
    assert.deepEqual(fieldsIn(tooLong), ['reason']);

    const res = await cancel(world.buyer, order.id);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.order_status, 'cancelled');
    assert.deepEqual(await reservationsOf(order.id), []);
    assert.deepEqual((await historyOf(order.id)).at(-1), {
      from_value: 'requested',
      to_value: 'cancelled',
      actor_type: 'user',
      actor_id: world.buyer.id,
      reason: null,
    });
    const [notice] = await notificationsOf(world.farmer.id, 'order.cancelled', order.id);
    assert.equal(notice.params.cancelled_by, 'buyer');

    const again = await cancel(world.buyer, order.id);
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'ORDER_NOT_CANCELLABLE');
  });

  it('tells the farmer to reject a request rather than cancel it (decision 19)', async () => {
    const order = await newOrder();
    const res = await cancel(world.farmer, order.id);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'USE_REJECT');
    assert.equal((await orderRow(order.id)).order_status, 'requested');
  });

  it('releases the reserved stock (FR-20g)', async () => {
    const order = await acceptedOrder({ quantity: '20' });
    const held = await listingStock(listing.id);

    const res = await cancel(world.buyer, order.id);
    assert.equal(res.status, 200);
    const [restored] = await query('SELECT ($1::numeric + 20)::numeric(14,3)::text AS v', [held]);
    assert.equal(await listingStock(listing.id), restored.v);

    const [reservation] = await reservationsOf(order.id);
    assert.equal(reservation.status, 'released');
    assert.equal(reservation.release_reason, 'order_cancelled');
    assert.deepEqual(
      (await movementsOf(order.id)).map(({ delta, reason }) => ({ delta, reason })),
      [
        { delta: '-20.000', reason: 'reserve' },
        { delta: '20.000', reason: 'release' },
      ],
    );
  });

  it('lets the farmer cancel an accepted order, with a masked reason (FR-14)', async () => {
    const order = await acceptedOrder();

    const res = await cancel(world.farmer, order.id, { reason: 'test_ write to me@example.com' });
    assert.equal(res.status, 200);
    assert.match(res.body.message, /hidden/);
    assert.equal((await reservationsOf(order.id))[0].status, 'released');
    const [last] = (await historyOf(order.id)).slice(-1);
    assert.doesNotMatch(last.reason, /example\.com/);
    const [notice] = await notificationsOf(world.buyer.id, 'order.cancelled', order.id);
    assert.equal(notice.params.cancelled_by, 'farmer');
  });

  it('closes a proposal still waiting for the buyer', async () => {
    const order = await newOrder();
    const proposed = await act(world.farmer, order.id, 'propose-changes', {
      unit_price: '45.00',
      policy_versions: world.versions,
    });
    assert.equal(proposed.status, 200);

    assert.equal((await cancel(world.farmer, order.id)).status, 200);
    const proposals = await query(
      'SELECT status, responded_at IS NOT NULL AS answered FROM order_change_proposals WHERE order_id = $1',
      [order.id],
    );
    assert.deepEqual(proposals, [{ status: 'declined', answered: true }]);
  });

  it('refuses once payment has started or been made', async () => {
    const order = await acceptedOrder();
    // Payments arrive in step 16, so the payment state is set directly.
    for (const [state, code] of [
      ['pending', 'PAYMENT_IN_PROGRESS'],
      ['paid', 'ORDER_ALREADY_PAID'],
    ]) {
      await query('UPDATE orders SET payment_status = $2 WHERE id = $1', [order.id, state]);
      const res = await cancel(world.buyer, order.id);
      assert.equal(res.status, 409);
      assert.equal(res.body.code, code);
      const staffRes = await staffCancel(admin, order.id);
      assert.equal(staffRes.status, 409);
      assert.equal(staffRes.body.code, code);
    }
    await query(`UPDATE orders SET payment_status = 'unpaid' WHERE id = $1`, [order.id]);
    assert.equal((await reservationsOf(order.id))[0].status, 'active');
  });
});

describe('FR-2f, FR-36e staff cancelling a restricted user’s order', () => {
  it('needs user_management and a reason', async () => {
    const order = await newOrder();
    const reportsOnly = await createAdmin(['reports']);

    assert.equal((await staffCancel(world.buyer, order.id)).status, 403);
    assert.equal((await staffCancel(reportsOnly, order.id)).status, 403);
    const noReason = await staffCancel(admin, order.id, {});
    assert.equal(noReason.status, 422);
    assert.deepEqual(fieldsIn(noReason), ['reason']);
    assert.equal((await staffCancel(admin, randomUUID())).status, 404);

    const notRestricted = await staffCancel(admin, order.id);
    assert.equal(notRestricted.status, 409);
    assert.equal(notRestricted.body.code, 'PARTY_NOT_RESTRICTED');
    assert.equal((await orderRow(order.id)).order_status, 'requested');
  });

  it('cancels the order of a suspended farmer, releases stock and audits it', async () => {
    const order = await acceptedOrder({ quantity: '20' });
    const held = await listingStock(listing.id);
    await setStatus(world.farmer.id, 'suspended');
    try {
      const res = await staffCancel(admin, order.id);
      assert.equal(res.status, 200);
      assert.equal(res.body.payload.order_status, 'cancelled');
    } finally {
      await setStatus(world.farmer.id, 'active');
    }

    const [restored] = await query('SELECT ($1::numeric + 20)::numeric(14,3)::text AS v', [held]);
    assert.equal(await listingStock(listing.id), restored.v);
    assert.equal((await reservationsOf(order.id))[0].status, 'released');

    // The parties read the history, so the staff reason is kept in the audit entry only.
    assert.deepEqual((await historyOf(order.id)).at(-1), {
      from_value: 'awaiting_payment',
      to_value: 'cancelled',
      actor_type: 'user',
      actor_id: admin.id,
      reason: null,
    });
    assert.deepEqual(await auditOf('order', order.id), [
      {
        actor_id: admin.id,
        action: 'order.cancel',
        reason: REASON,
        old_values: { order_status: 'awaiting_payment' },
        new_values: { order_status: 'cancelled' },
      },
    ]);
    for (const userId of [world.buyer.id, world.farmer.id]) {
      const [notice] = await notificationsOf(userId, 'order.cancelled', order.id);
      assert.equal(notice.params.cancelled_by, 'staff');
    }
  });
});
