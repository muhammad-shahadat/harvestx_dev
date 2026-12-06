// Step 19. FR-30b, FR-30d, FR-30g, FR-30h, FR-31d, FR-31g, FR-31h, FR-40g: accepting a delivery,
// the auto-accept job and the settlement they write.
//
// Orders, settlements, complaints and the rows they reference stay on the database; accounts are
// retired. Uploads and payments go to stubs (uploads.js, setupEnv.js).
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { notificationsOf, setUpOrderParties } from './helpers/orders.js';
import { setListingStock } from './helpers/payments.js';
import { historyOfKind, paidOrder, refundAction } from './helpers/refunds.js';
import { createPartner } from './helpers/shipments.js';
import {
  acceptDelivery,
  acceptanceState,
  complain,
  complaintsOf,
  deliveredOrder,
  endInspection,
  expectedStatement,
  raised,
  resolve,
  settlementsOf,
} from './helpers/complaints.js';
import { runAutoAcceptDeliveryJob } from '../src/jobs/autoAcceptDeliveryJob.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { resetFakeGateway } from '../src/services/fakePaymentGateway.js';

const cleanup = createCleanup();
const keep = createCleanup();

let world;
let listing;
let operator;
let refundsAdmin;
let partner;

const delivered = (options) => deliveredOrder(world, listing, operator, partner, options);

const assertStatement = async (orderId, quantity = null, basis = 'accepted') => {
  const rows = await settlementsOf(orderId);
  assert.equal(rows.length, 1);
  const expected = await expectedStatement(orderId, quantity);
  assert.partialDeepStrictEqual(rows[0], {
    version: 1,
    is_current: true,
    quantity_basis: basis,
    product_value: expected.product_value,
    commission_amount: expected.commission_amount,
    refunds_deducted: '0.00',
    adjustments_deducted: '0.00',
    net_payable: expected.net,
    eligibility: 'eligible',
    hold_reason: null,
  });
};

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  listing = await world.liveListing({ available_quantity: '1000' });
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  refundsAdmin = await createAdmin(['refunds']);
  partner = await createPartner(operator);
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

describe('FR-30b accepting a delivery', () => {
  it('is the buyer’s alone; anyone else gets 404', async () => {
    const order = await delivered();
    for (const user of [world.otherBuyer, world.farmer, world.otherFarmer, refundsAdmin]) {
      assert.equal((await acceptDelivery(user, order.id)).status, 404);
    }
    assert.equal((await acceptDelivery(world.buyer, randomUUID())).status, 404);
    assert.equal((await acceptDelivery(world.buyer, 'nope')).status, 422);
    assert.equal((await acceptanceState(order.id)).acceptance_status, 'pending');
    assert.deepEqual(await settlementsOf(order.id), []);
  });

  it('is refused before delivery', async () => {
    const { order } = await paidOrder(world, listing, operator);
    const res = await acceptDelivery(world.buyer, order.id);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'DELIVERY_NOT_AWAITING_ACCEPTANCE');
  });

  it('inside the period completes the order and writes an eligible statement', async () => {
    const order = await delivered();
    const res = await acceptDelivery(world.buyer, order.id);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.payload.acceptance_status, 'accepted');

    const state = await acceptanceState(order.id);
    assert.equal(state.order_status, 'completed');
    // FR-30g: receipt and acceptance keep their own times.
    assert.ok(state.delivered_at && state.buyer_accepted_at);
    assert.ok(state.buyer_accepted_at > state.delivered_at);
    await assertStatement(order.id);
    assert.equal((await historyOfKind(order.id, 'acceptance')).at(-1).to_value, 'accepted');
    assert.equal(
      (await notificationsOf(world.farmer.id, 'order.delivery_accepted', order.id)).length,
      1,
    );

    const again = await acceptDelivery(world.buyer, order.id);
    assert.equal(again.body.code, 'DELIVERY_ALREADY_ACCEPTED');
    const late = await complain(world.buyer, order.id);
    assert.equal(late.body.code, 'DELIVERY_ALREADY_ACCEPTED');
    assert.equal((await settlementsOf(order.id)).length, 1);
  });

  it('is refused after the period', async () => {
    const order = await delivered();
    await endInspection(order.id);
    const res = await acceptDelivery(world.buyer, order.id);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'INSPECTION_PERIOD_ENDED');
    assert.deepEqual(await settlementsOf(order.id), []);
  });

  it('pays for the collected quantity after a shortage, deducted only once', async () => {
    const order = await delivered({ actualQuantity: '10' });
    assert.equal((await acceptDelivery(world.buyer, order.id)).status, 200);
    // The shortage refund is still to be paid back; the statement already leaves the goods out.
    await assertStatement(order.id, '10', 'actual');

    const [refund] = await query(
      `SELECT id FROM refunds WHERE order_id = $1 AND category = 'shortage'`,
      [order.id],
    );
    for (const action of ['approve', 'process']) {
      const res = await refundAction(refundsAdmin, refund.id, action);
      assert.equal(res.status, 200, JSON.stringify(res.body));
    }
    await assertStatement(order.id, '10', 'actual');
  });
});

describe('FR-30h accept and complaint at the same moment', () => {
  it('give one outcome', async () => {
    for (let round = 0; round < 3; round += 1) {
      const order = await delivered();
      const [accept, complaint] = await Promise.all([
        acceptDelivery(world.buyer, order.id),
        complain(world.buyer, order.id),
      ]);
      const statuses = [accept.status, complaint.status];
      assert.equal(statuses.filter((status) => status < 300).length, 1, String(statuses));
      assert.equal(statuses.filter((status) => status === 409).length, 1, String(statuses));

      const accepted = accept.status === 200;
      assert.equal(
        (await acceptanceState(order.id)).acceptance_status,
        accepted ? 'accepted' : 'complained',
      );
      assert.equal((await complaintsOf(order.id)).length, accepted ? 0 : 1);
      assert.equal((await settlementsOf(order.id)).length, accepted ? 1 : 0);
    }
  });
});

describe('FR-30d, FR-31g the auto-accept job', () => {
  it('leaves a running period alone', async () => {
    const order = await delivered();
    await runAutoAcceptDeliveryJob();
    assert.equal((await acceptanceState(order.id)).acceptance_status, 'pending');
    assert.deepEqual(await settlementsOf(order.id), []);
  });

  it('run twice and in parallel writes one settlement', async () => {
    const order = await delivered();
    await endInspection(order.id);
    await Promise.all([runAutoAcceptDeliveryJob(), runAutoAcceptDeliveryJob()]);
    await runAutoAcceptDeliveryJob();

    const state = await acceptanceState(order.id);
    assert.equal(state.acceptance_status, 'auto_accepted');
    assert.equal(state.order_status, 'completed');
    assert.equal(state.buyer_accepted_at, null);
    await assertStatement(order.id);
    const history = await historyOfKind(order.id, 'acceptance');
    assert.equal(history.filter((row) => row.to_value === 'auto_accepted').length, 1);
    assert.equal(history.at(-1).actor_type, 'system');
    for (const user of [world.buyer, world.farmer]) {
      assert.equal(
        (await notificationsOf(user.id, 'order.delivery_auto_accepted', order.id)).length,
        1,
      );
    }
  });

  it('an open complaint holds the settlement until it is resolved', async () => {
    const order = await delivered();
    const complaint = await raised(world, order.id);
    await endInspection(order.id);
    await runAutoAcceptDeliveryJob();
    assert.equal((await acceptanceState(order.id)).acceptance_status, 'complained');
    assert.deepEqual(await settlementsOf(order.id), []);

    const res = await resolve(refundsAdmin, complaint.id, { outcome: 'rejected' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    await assertStatement(order.id);
  });
});
