// FR-2f, FR-36e, FR-1f: staff oversight of orders. The order and the rows it points at stay, as in
// orders.test.js; policy texts, coverage rows and staff accounts with no audit trail are deleted.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as, createUpazila } from './helpers/data.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { createFarmer, createListing, listingBody, makeLive, seedIds } from './helpers/listings.js';
import { createBuyer } from './helpers/chat.js';
import {
  addressOf,
  coverRoute,
  freeDistrictPair,
  orderBody,
  placeOrder,
  publishTestPolicies,
} from './helpers/orders.js';

const PERMISSIONS = ['user_management', 'refunds', 'payouts', 'reconciliation', 'reports'];
// Random per run, in case an earlier run's retired account still holds one.
const MOBILE = `0171${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;

const cleanup = createCleanup();
const keep = createCleanup();
let admin;
let farmer;
let buyer;
let order;

before(async () => {
  await retireTestAccounts();
  const ids = await seedIds();
  const pair = await freeDistrictPair();
  const origin = await createUpazila(keep, pair.origin);
  const destination = await createUpazila(keep, pair.destination);
  farmer = await createFarmer(origin);
  const listing = await createListing(
    farmer,
    listingBody(ids, origin, { asking_price: '25.00' }),
  );
  await makeLive(listing.id);
  buyer = await createBuyer(keep, destination);
  await query('UPDATE users SET mobile_number = $2 WHERE id = $1', [buyer.id, MOBILE]);
  await coverRoute(cleanup, origin, destination);
  await publishTestPolicies(cleanup);
  order = await placeOrder(buyer, orderBody(listing.id, await addressOf(buyer.id)));
  admin = await createAdmin(['reports'], { cleanup });
});

after(async () => {
  try {
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-2f, FR-36e admin orders: access', () => {
  it('lets an administrator with any order duty read', async () => {
    assert.equal((await api().get('/api/v1/admin/orders')).status, 401);
    for (const permission of PERMISSIONS) {
      const staff = await createAdmin([permission], { cleanup });
      assert.equal((await as(staff, 'get', '/admin/orders')).status, 200, permission);
      assert.equal((await as(staff, 'get', `/admin/orders/${order.id}`)).status, 200, permission);
    }
  });

  it('refuses other staff, the parties and other users', async () => {
    const refused = [
      await createAdmin(['settings', 'logistics'], { cleanup }),
      await createAccount({ cleanup, role: 'logistics_operator', permissions: PERMISSIONS }),
      await createAccount({ cleanup }),
      buyer,
      farmer,
    ];
    for (const user of refused) {
      assert.equal((await as(user, 'get', '/admin/orders')).status, 403);
      assert.equal((await as(user, 'get', `/admin/orders/${order.id}`)).status, 403);
    }
  });
});

describe('FR-2f, FR-36e admin orders: reading', () => {
  it('filters the list', async () => {
    const byUser = await as(admin, 'get', `/admin/orders?user_id=${buyer.id}`);
    assert.equal(byUser.status, 200);
    assert.deepEqual(
      byUser.body.payload.items.map((item) => item.id),
      [order.id],
    );
    assert.equal(byUser.body.payload.items[0].farmer_id, farmer.id);

    const byNumber = await as(admin, 'get', `/admin/orders?order_number=${order.order_number}`);
    assert.deepEqual(
      byNumber.body.payload.items.map((item) => item.id),
      [order.id],
    );

    const byStatus = await as(
      admin,
      'get',
      `/admin/orders?user_id=${farmer.id}&order_status=requested&payment_status=unpaid`,
    );
    assert.equal(byStatus.body.payload.pagination.total, 1);
    const none = await as(admin, 'get', `/admin/orders?user_id=${farmer.id}&order_status=confirmed`);
    assert.deepEqual(none.body.payload.items, []);

    for (const bad of ['order_status=paid', 'payment_status=done', 'user_id=1', 'limit=0']) {
      assert.equal((await as(admin, 'get', `/admin/orders?${bad}`)).status, 422, bad);
    }
  });

  it('shows the whole order with contacts, snapshots and history (FR-1f)', async () => {
    const res = await as(admin, 'get', `/admin/orders/${order.id}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    const view = res.body.payload;
    assert.equal(view.buyer.id, buyer.id);
    assert.equal(view.buyer.mobile_number, MOBILE);
    assert.equal(view.buyer.email, buyer.email);
    assert.equal(view.farmer.id, farmer.id);
    assert.equal(view.buyer_business_name, 'test_business');
    assert.equal(view.delivery_plan, null);
    assert.equal(view.pending_change, null);

    assert.equal(view.snapshots.length, 1);
    const [snapshot] = view.snapshots;
    assert.equal(snapshot.version, 1);
    assert.equal(snapshot.is_current, true);
    assert.equal(snapshot.unit_price, '25.00');
    assert.equal(snapshot.delivery_address.address_line, 'test_road');
    // Setting values go out as text, so no rate becomes a float.
    assert.equal(typeof snapshot.settings_used.commission_rate.value, 'string');
    assert.equal(typeof snapshot.settings_used.platform_charge.value.mode, 'string');
    assert.equal(typeof snapshot.settings_used.acceptance_period_hours.version, 'number');

    assert.deepEqual(
      view.history.map(({ to_value, actor_id, actor_role }) => ({ to_value, actor_id, actor_role })),
      [{ to_value: 'requested', actor_id: buyer.id, actor_role: 'buyer' }],
    );

    // The parties' own view never carries the contact.
    const partyView = (await as(farmer, 'get', `/orders/${order.id}`)).body.payload;
    assert.equal(JSON.stringify(partyView).includes(MOBILE), false);
  });

  it('answers 404 for an unknown order', async () => {
    const res = await as(admin, 'get', `/admin/orders/${randomUUID()}`);
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'ORDER_NOT_FOUND');
  });
});
