// Step 23. FR-35a to FR-35e, FR-1f, FR-40g: the five dashboards.
//
// Orders and payments stay on the database; chats, demand rows, applications and notices written
// here are removed, and accounts are retired.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { api, closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { createOffer, removeChats, sendText, startChat } from './helpers/chat.js';
import { setUpOrderParties } from './helpers/orders.js';
import { setListingStock } from './helpers/payments.js';
import { paidOrder } from './helpers/refunds.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { resetFakeGateway } from '../src/services/fakePaymentGateway.js';
import { imageStore } from './helpers/uploads.js';
import { STAFF_PERMISSIONS } from '../src/config/staff.js';

const cleanup = createCleanup();
const keep = createCleanup();

const PATHS = ['farmer', 'buyer', 'admin', 'logistics', 'general'];

// The sections each permission opens; the others open none.
const SECTIONS = {
  approvals: ['pending_approvals'],
  listing_moderation: ['flagged_images'],
  reports: ['reports'],
  refunds: ['open_complaints', 'refunds'],
  payouts: ['payouts'],
  reconciliation: ['payment_discrepancies'],
  logistics: ['aggregation_progress'],
};

let world;
let order;
let payment;
let offer;
let general;
let operator;
let otherOperator;

const dashboard = (user, name) => as(user, 'get', `/dashboards/${name}`);

const read = async (user, name) => {
  const res = await dashboard(user, name);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.headers['cache-control'], 'no-store');
  return res.body.payload;
};

const ids = (section) => section.items.map((item) => item.id);

before(async () => {
  await retireTestAccounts();
  await resetRateLimits();
  resetFakeGateway();
  imageStore.reset();
  world = await setUpOrderParties({ cleanup, keep });
  const listing = await world.liveListing({ available_quantity: '1000' });
  await setListingStock(listing.id, '1000');
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  otherOperator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  ({ order, payment } = await paidOrder(world, listing, operator));
  const chat = await startChat(world.buyer, { listing_id: listing.id });
  const sent = await sendText(world.buyer, chat.id, 'test_message is it still there');
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  offer = await createOffer(world.buyer, world.farmer, world.ids, world.origin);

  general = await createAccount({ cleanup, mobileNumber: '01712345678' });
  const [application] = await query(
    `INSERT INTO role_applications (user_id, kind) VALUES ($1, 'farmer') RETURNING id`,
    [general.id],
  );
  cleanup.track('role_applications', 'id', application.id);
  await query(
    `INSERT INTO notifications (user_id, type, params) VALUES ($1, 'aggregation.threshold_reached', $2)`,
    [operator.id, JSON.stringify({ test: 'mine' })],
  );
});

beforeEach(async () => {
  await resetRateLimits();
});

after(async () => {
  try {
    resetFakeGateway();
    await removeChats([world.buyer.id, world.farmer.id, operator.id, otherOperator.id]);
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-35: who may open which dashboard', () => {
  it('needs a login', async () => {
    for (const name of PATHS) {
      assert.equal((await api().get(`/api/v1/dashboards/${name}`)).status, 401);
    }
  });

  it('refuses every other role with 403', async () => {
    const callers = {
      farmer: world.farmer,
      buyer: world.buyer,
      general,
      admin: await createAdmin([]),
      logistics: operator,
    };
    for (const name of PATHS) {
      for (const [role, user] of Object.entries(callers)) {
        // An administrator needs the logistics permission for that dashboard; this one has none.
        const expected = role === name ? 200 : 403;
        assert.equal((await dashboard(user, name)).status, expected, `${role} on ${name}`);
      }
    }
  });

  it('opens the logistics dashboard only with the logistics permission (FR-35d)', async () => {
    assert.equal((await dashboard(await createAdmin(['logistics']), 'logistics')).status, 200);
    assert.equal((await dashboard(await createAdmin(['refunds']), 'logistics')).status, 403);
    const bare = await createAccount({ role: 'logistics_operator' });
    assert.equal((await dashboard(bare, 'logistics')).status, 403);
  });
});

describe('FR-35c: the administrator sees only their own sections', () => {
  it('shows each permission only what it covers', async () => {
    for (const permission of STAFF_PERMISSIONS) {
      const payload = await read(await createAdmin([permission]), 'admin');
      assert.deepEqual(Object.keys(payload).sort(), [...(SECTIONS[permission] ?? [])].sort(), permission);
    }
    assert.deepEqual(await read(await createAdmin([]), 'admin'), {});
  });

  it('shows every section to an administrator with every permission', async () => {
    const payload = await read(await createAdmin(STAFF_PERMISSIONS), 'admin');
    assert.deepEqual(Object.keys(payload).sort(), Object.values(SECTIONS).flat().sort());
    assert.ok(payload.pending_approvals.count >= 1);
    assert.equal(typeof payload.payouts.counts, 'object');
    assert.ok(!JSON.stringify(payload).includes('mobile_number'));
  });
});

describe('FR-35a, FR-35b, FR-40g: the parties see their own records', () => {
  it('shows the farmer their listings, inquiries, orders, payouts and offers', async () => {
    const mine = await read(world.farmer, 'farmer');
    assert.deepEqual(Object.keys(mine).sort(), [
      'demand_offers', 'inquiries', 'listings', 'orders', 'payouts',
    ]);
    assert.ok(ids(mine.orders).includes(order.id));
    assert.equal(mine.orders.counts.confirmed, 1);
    assert.equal(mine.listings.counts.live, 1);
    assert.equal(mine.inquiries.total, 1);
    assert.equal(mine.inquiries.unread_count, 1);
    assert.deepEqual(ids(mine.demand_offers), [offer.offerId]);
    assert.equal(mine.demand_offers.items[0].demand_request.id, offer.demandId);

    const theirs = await read(world.otherFarmer, 'farmer');
    for (const section of Object.values(theirs)) {
      assert.deepEqual(section.items, []);
    }
    assert.equal(theirs.inquiries.unread_count, 0);
  });

  it('shows the buyer their chats, orders, payments, deliveries and demand', async () => {
    const mine = await read(world.buyer, 'buyer');
    assert.deepEqual(Object.keys(mine).sort(), [
      'conversations', 'deliveries', 'demand_requests', 'orders', 'payments',
    ]);
    assert.ok(ids(mine.orders).includes(order.id));
    assert.ok(ids(mine.payments).includes(payment.id));
    assert.equal(mine.payments.totals.find((row) => row.status === 'succeeded').total_amount, payment.amount);
    assert.deepEqual(ids(mine.demand_requests), [offer.demandId]);
    assert.equal(mine.demand_requests.items[0].offer_count, 1);
    assert.equal(mine.conversations.total, 1);
    assert.ok(!JSON.stringify(mine).includes('mobile'));
    assert.ok(!JSON.stringify(mine).includes('confirmation_code'));

    const theirs = await read(world.otherBuyer, 'buyer');
    for (const section of Object.values(theirs)) {
      assert.deepEqual(section.items, []);
    }
  });
});

describe('FR-35d, FR-35e: logistics and general users', () => {
  it('shows operations their queues and their own threshold notices', async () => {
    const mine = await read(operator, 'logistics');
    assert.deepEqual(Object.keys(mine).sort(), [
      'awaiting_assignment', 'awaiting_delivery_plan', 'delivery_exceptions', 'pickups',
      'shipments', 'threshold_notices',
    ]);
    assert.ok(mine.awaiting_assignment.count >= 1);
    assert.deepEqual(mine.threshold_notices.items.map((item) => item.params), [{ test: 'mine' }]);
    assert.equal(mine.threshold_notices.unread_count, 1);
    const theirs = await read(otherOperator, 'logistics');
    assert.deepEqual(theirs.threshold_notices.items, []);
  });

  it('shows a general user their profile and applications, without the mobile number', async () => {
    const mine = await read(general, 'general');
    assert.equal(mine.profile.id, general.id);
    assert.equal(mine.profile.mobile_number, undefined);
    assert.equal(mine.profile.password_hash, undefined);
    assert.deepEqual(
      mine.applications.map(({ kind, status }) => ({ kind, status })),
      [{ kind: 'farmer', status: 'pending' }],
    );
    const other = await read(await createAccount({ cleanup }), 'general');
    assert.deepEqual(other.applications, []);
  });
});
