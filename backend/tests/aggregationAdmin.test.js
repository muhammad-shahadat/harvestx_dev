// FR-16a, FR-16c, FR-36h (thresholds, Admin(settings)) and FR-17c, FR-17f, FR-35c (pools,
// Staff(logistics)).
//
// Audit entries are append-only, so the administrators stay (retired afterwards). Thresholds are
// deleted; pools stay, closed, with the orders that point at them.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { auditOf, createRefusedCallers, fieldsIn } from './helpers/admin.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { orderBody, placeOrder, setUpOrderParties } from './helpers/orders.js';
import {
  acceptAs,
  aggregationOf,
  openPoolOf,
  poolRow,
  resetAggregation,
  setThreshold,
} from './helpers/aggregation.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';

const cleanup = createCleanup();
const keep = createCleanup();

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

let world;
let admin;
let operator;
let district;
let crop;

const thresholds = (user, suffix = '') => as(user, 'post', `/admin/aggregation-thresholds${suffix}`);

const poolInStatus = async (minKg, quantity) => {
  await setThreshold(admin, district, crop, minKg);
  const listing = await world.liveListing({ available_quantity: '100' });
  const order = await placeOrder(
    world.buyer,
    orderBody(listing.id, world.buyerAddressId, { quantity }),
  );
  assert.equal((await acceptAs(world.farmer, order.id, world.versions)).status, 200);
  return (await aggregationOf(order.id)).aggregation_pool_id;
};

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  district = world.origin.district_id;
  crop = world.ids.crop_id;
  admin = await createAdmin(['settings']);
  cleanup.track('aggregation_thresholds', 'set_by', admin.id);
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
});

beforeEach(async () => {
  await resetRateLimits();
  await resetAggregation(district, crop);
});

after(async () => {
  try {
    await resetAggregation(district, crop);
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-16a thresholds: who may', () => {
  it('is for administrators with settings', async () => {
    for (const caller of await createRefusedCallers(cleanup, 'settings')) {
      assert.equal((await as(caller, 'get', '/admin/aggregation-thresholds')).status, 403);
      const res = await thresholds(caller).send({ district_id: district, crop_id: crop, min_kg: '10' });
      assert.equal(res.status, 403);
    }
    assert.equal((await as(world.buyer, 'get', '/admin/aggregation-thresholds')).status, 403);
  });
});

describe('FR-16a, FR-16c setting a threshold', () => {
  it('validates the body', async () => {
    const res = await thresholds(admin).send({ district_id: 'x', crop_id: 0, min_kg: 12 });
    assert.equal(res.status, 422);
    assert.deepEqual(fieldsIn(res), ['crop_id', 'district_id', 'min_kg']);

    for (const minKg of ['0', '-5', '1.2345', '1e3', '999999999999']) {
      const bad = await thresholds(admin).send({ district_id: district, crop_id: crop, min_kg: minKg });
      assert.equal(bad.status, 422, minKg);
      assert.deepEqual(fieldsIn(bad), ['min_kg']);
    }
    const longReason = await thresholds(admin).send({
      district_id: district,
      crop_id: crop,
      min_kg: '10',
      reason: 'x'.repeat(501),
    });
    assert.deepEqual(fieldsIn(longReason), ['reason']);
  });

  it('refuses an unknown district or crop', async () => {
    const noDistrict = await thresholds(admin).send({ district_id: 32000, crop_id: crop, min_kg: '10' });
    assert.equal(noDistrict.status, 422);
    assert.equal(noDistrict.body.code, 'DISTRICT_NOT_FOUND');
    const noCrop = await thresholds(admin).send({ district_id: district, crop_id: 2_000_000_000, min_kg: '10' });
    assert.equal(noCrop.status, 422);
    assert.equal(noCrop.body.code, 'CROP_NOT_FOUND');
  });

  it('replaces the active threshold, keeps the old one and audits both', async () => {
    const first = await thresholds(admin).send({
      district_id: district,
      crop_id: crop,
      min_kg: '500',
      reason: 'test_first',
    });
    assert.equal(first.status, 201);
    const created = first.body.payload.threshold;
    assert.equal(created.min_kg, '500.000');
    assert.equal(created.is_active, true);
    assert.equal(created.district_id, district);
    assert.equal(created.set_by, admin.id);
    assert.ok(created.crop_name_en);
    assert.equal(first.body.payload.replaced_threshold_id, null);

    const second = await thresholds(admin).send({ district_id: district, crop_id: crop, min_kg: '400.5' });
    assert.equal(second.status, 201);
    assert.equal(second.body.payload.replaced_threshold_id, created.id);
    const [old] = await query(
      'SELECT is_active, deactivated_at FROM aggregation_thresholds WHERE id = $1',
      [created.id],
    );
    assert.equal(old.is_active, false);
    assert.ok(old.deactivated_at);

    const [createdAudit] = await auditOf('aggregation_threshold', created.id);
    assert.equal(createdAudit.action, 'aggregation_threshold.create');
    assert.equal(createdAudit.actor_id, admin.id);
    assert.equal(createdAudit.reason, 'test_first');
    const [replaceAudit] = await auditOf('aggregation_threshold', second.body.payload.threshold.id);
    assert.equal(replaceAudit.action, 'aggregation_threshold.replace');
    assert.deepEqual(replaceAudit.old_values, { id: created.id, min_kg: '500.000' });
    assert.equal(replaceAudit.new_values.min_kg, '400.5');

    // Listing, filtered, newest first.
    const list = await as(
      admin,
      'get',
      `/admin/aggregation-thresholds?district_id=${district}&crop_id=${crop}&limit=2`,
    );
    assert.equal(list.status, 200);
    assert.deepEqual(
      list.body.payload.items.map((row) => row.id),
      [second.body.payload.threshold.id, created.id],
    );
    assert.equal(list.body.payload.pagination.limit, 2);
    const active = await as(
      admin,
      'get',
      `/admin/aggregation-thresholds?district_id=${district}&crop_id=${crop}&is_active=true`,
    );
    assert.deepEqual(
      active.body.payload.items.map((row) => row.id),
      [second.body.payload.threshold.id],
    );
    const badQuery = await as(admin, 'get', '/admin/aggregation-thresholds?is_active=yes&limit=500');
    assert.equal(badQuery.status, 422);
    assert.deepEqual(fieldsIn(badQuery), ['is_active', 'limit']);
  });

  it('allows one active threshold under parallel changes', async () => {
    const results = await Promise.all(
      ['100', '200', '300'].map((minKg) =>
        thresholds(admin).send({ district_id: district, crop_id: crop, min_kg: minKg }),
      ),
    );
    assert.deepEqual(results.map((res) => res.status), [201, 201, 201]);
    const [row] = await query(
      `SELECT count(*)::int AS active FROM aggregation_thresholds
        WHERE district_id = $1 AND crop_id = $2 AND is_active`,
      [district, crop],
    );
    assert.equal(row.active, 1);
  });
});

describe('FR-16c removing a threshold', () => {
  it('deactivates it once, audited', async () => {
    const set = await setThreshold(admin, district, crop, '100');
    const path = `/${set.threshold.id}/deactivate`;

    assert.equal((await thresholds(world.buyer, path).send({})).status, 403);
    assert.equal((await thresholds(admin, '/nope/deactivate').send({})).status, 422);
    assert.equal((await thresholds(admin, `/${UNKNOWN_ID}/deactivate`).send({})).status, 404);

    const res = await thresholds(admin, path).send({});
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.threshold.is_active, false);
    assert.equal(res.body.payload.closed_pool_id, null);
    const again = await thresholds(admin, path).send({});
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'THRESHOLD_NOT_ACTIVE');

    const audit = await auditOf('aggregation_threshold', set.threshold.id);
    assert.deepEqual(
      audit.map((row) => row.action),
      ['aggregation_threshold.create', 'aggregation_threshold.deactivate'],
    );
  });
});

describe('FR-17c, FR-17f pools for operations', () => {
  it('is for admins and logistics operators holding logistics', async () => {
    const refused = [
      world.buyer,
      await createAdmin(['settings']),
      await createAccount({ role: 'logistics_operator', permissions: ['settings'] }),
      // The permission alone is not enough.
      await createAccount({ role: 'general_user', permissions: ['logistics'] }),
    ];
    for (const caller of refused) {
      assert.equal((await as(caller, 'get', '/logistics/aggregation-pools')).status, 403);
      const res = await as(caller, 'post', `/logistics/aggregation-pools/${UNKNOWN_ID}/close`).send({});
      assert.equal(res.status, 403);
    }
    const logisticsAdmin = await createAdmin(['logistics']);
    assert.equal((await as(logisticsAdmin, 'get', '/logistics/aggregation-pools')).status, 200);
  });

  it('lists pools with their totals, filtered', async () => {
    const poolId = await poolInStatus('100', '30');
    const res = await as(
      operator,
      'get',
      `/logistics/aggregation-pools?district_id=${district}&crop_id=${crop}&status=collecting`,
    );
    assert.equal(res.status, 200);
    const [pool] = res.body.payload.items;
    assert.equal(pool.id, poolId);
    assert.equal(pool.total_kg, '30.000');
    assert.equal(pool.threshold_kg, '100.000');
    assert.equal(pool.waiting_order_count, 1);
    assert.equal(pool.confirmed_order_count, 0);
    assert.equal(pool.released_kg, '0.000');
    assert.equal(res.body.payload.pagination.total, 1);

    const bad = await as(operator, 'get', '/logistics/aggregation-pools?status=open&page=0');
    assert.equal(bad.status, 422);
    assert.deepEqual(fieldsIn(bad), ['page', 'status']);
  });

  it('closes only a reached pool, once, audited; the next order opens a new pool', async () => {
    const collectingId = await poolInStatus('100', '30');
    const notReached = await as(operator, 'post', `/logistics/aggregation-pools/${collectingId}/close`).send({});
    assert.equal(notReached.status, 409);
    assert.equal(notReached.body.code, 'POOL_NOT_REACHED');
    await resetAggregation(district, crop);

    const reachedId = await poolInStatus('20', '30');
    assert.equal((await poolRow(reachedId)).status, 'reached');
    const path = `/logistics/aggregation-pools/${reachedId}/close`;
    const res = await as(operator, 'post', path).send({ reason: 'test_run dispatched' });
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.status, 'closed');
    assert.equal(res.body.payload.confirmed_order_count, 1);
    const closed = await poolRow(reachedId);
    assert.equal(closed.closed_by, operator.id);
    assert.ok(closed.closed_at);

    const again = await as(operator, 'post', path).send({});
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'POOL_ALREADY_CLOSED');
    assert.equal((await as(operator, 'post', `/logistics/aggregation-pools/${UNKNOWN_ID}/close`).send({})).status, 404);

    const [audit] = await auditOf('aggregation_pool', reachedId);
    assert.equal(audit.action, 'aggregation_pool.close');
    assert.equal(audit.actor_id, operator.id);
    assert.equal(audit.reason, 'test_run dispatched');

    // The threshold is still active, so the next agreed order starts a new pool.
    const listing = await world.liveListing({ available_quantity: '100' });
    const order = await placeOrder(world.buyer, orderBody(listing.id, world.buyerAddressId));
    await acceptAs(world.farmer, order.id, world.versions);
    const fresh = await openPoolOf(district, crop);
    assert.notEqual(fresh.id, reachedId);
    assert.equal(fresh.status, 'reached');
  });
});
