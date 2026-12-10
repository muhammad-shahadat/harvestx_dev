// FR-20c, FR-20d: the jobs that expire unanswered orders and unconfirmed changes. Each must be safe
// to run twice, one run after another or two at once (SCHEMA_PLAN §5).
//
// The database is shared, so the jobs may also expire other leftovers; assertions look only at
// this file's own orders. Orders and their history stay (see orderResponses.test.js).
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { retireTestAccounts } from './helpers/staff.js';
import {
  act,
  historyOf,
  notificationsOf,
  orderBody,
  orderRow,
  placeOrder,
  setUpOrderParties,
} from './helpers/orders.js';
import { runExpireUnansweredOrdersJob } from '../src/jobs/expireUnansweredOrdersJob.js';
import { runExpireUnconfirmedChangesJob } from '../src/jobs/expireUnconfirmedChangesJob.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';

const cleanup = createCleanup();
const keep = createCleanup();

let world;
let listing;

const newOrder = () => placeOrder(world.buyer, orderBody(listing.id, world.buyerAddressId));

const runTwiceThenTwiceAtOnce = async (job) => {
  await job();
  await job();
  await Promise.all([job(), job()]);
};

const expiries = async (orderId) =>
  (await historyOf(orderId)).filter((row) => row.to_value === 'expired');

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  listing = await world.liveListing({ available_quantity: '100' });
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

describe('FR-20c expire unanswered orders', () => {
  it('expires a request past its acceptance deadline once, and nothing else', async () => {
    const due = await newOrder();
    const notDue = await newOrder();
    await query(
      `UPDATE orders SET acceptance_deadline_at = now() - interval '1 minute' WHERE id = $1`,
      [due.id],
    );

    await runTwiceThenTwiceAtOnce(runExpireUnansweredOrdersJob);

    assert.equal((await orderRow(due.id)).order_status, 'expired');
    assert.deepEqual(await expiries(due.id), [
      {
        from_value: 'requested',
        to_value: 'expired',
        actor_type: 'system',
        actor_id: null,
        reason: null,
      },
    ]);
    for (const userId of [world.buyer.id, world.farmer.id]) {
      assert.equal((await notificationsOf(userId, 'order.expired', due.id)).length, 1);
    }

    assert.equal((await orderRow(notDue.id)).order_status, 'requested');
    assert.deepEqual(await expiries(notDue.id), []);

    const late = await act(world.farmer, due.id, 'accept', { policy_versions: world.versions });
    assert.equal(late.status, 409);
    assert.equal(late.body.code, 'ORDER_NOT_AWAITING_RESPONSE');
  });
});

describe('FR-20d expire unconfirmed changes', () => {
  const proposed = async () => {
    const order = await newOrder();
    const res = await act(world.farmer, order.id, 'propose-changes', {
      unit_price: '45.00',
      policy_versions: world.versions,
    });
    assert.equal(res.status, 200);
    return { order, proposalId: res.body.payload.pending_change.id };
  };

  it('ends an order whose changes went unanswered, once', async () => {
    const due = await proposed();
    const notDue = await proposed();
    await query(
      `UPDATE order_change_proposals SET deadline_at = now() - interval '1 minute' WHERE id = $1`,
      [due.proposalId],
    );

    await runTwiceThenTwiceAtOnce(runExpireUnconfirmedChangesJob);

    assert.equal((await orderRow(due.order.id)).order_status, 'expired');
    const [proposal] = await query(
      `SELECT status, responded_at IS NOT NULL AS answered FROM order_change_proposals WHERE id = $1`,
      [due.proposalId],
    );
    assert.deepEqual(proposal, { status: 'expired', answered: true });
    assert.deepEqual(await expiries(due.order.id), [
      {
        from_value: 'changes_proposed',
        to_value: 'expired',
        actor_type: 'system',
        actor_id: null,
        reason: null,
      },
    ]);
    for (const userId of [world.buyer.id, world.farmer.id]) {
      assert.equal(
        (await notificationsOf(userId, 'order.changes_expired', due.order.id)).length,
        1,
      );
    }

    assert.equal((await orderRow(notDue.order.id)).order_status, 'changes_proposed');
    const [pending] = await query('SELECT status FROM order_change_proposals WHERE id = $1', [
      notDue.proposalId,
    ]);
    assert.equal(pending.status, 'pending');
  });
});
