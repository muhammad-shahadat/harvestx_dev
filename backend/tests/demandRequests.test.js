// FR-41a, FR-41b, FR-41d, FR-41g, FR-41h, FR-41i, FR-4d, FR-2e, FR-14c, FR-36h: posting, browsing,
// closing, expiring and removing demand requests.
//
// Audit entries and masking events point at test users, who are retired rather than deleted where
// an append-only row refers to them.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, closePool, createCleanup, withTx } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as, createUpazila, GAZIPUR, DHAKA } from './helpers/data.js';
import { auditOf, createRefusedCallers, fieldsIn } from './helpers/admin.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { createFarmer, removeListings, seedIds } from './helpers/listings.js';
import { createBuyer, removeChats } from './helpers/chat.js';
import {
  demandBody,
  dhakaDay,
  insertDemand,
  noticesOf,
  offerBody,
  postDemand,
  sendOffer,
} from './helpers/demand.js';
import { runExpireDemandRequestsJob } from '../src/jobs/expireDemandRequestsJob.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';

const cleanup = createCleanup();
const users = [];
let ids;
let upazila;
let farmer;
let otherFarmer;
let buyer;
let otherBuyer;
let moderator;

const track = (user) => {
  users.push(user.id);
  return user;
};

const demandRow = async (id) => {
  const [row] = await query(
    'SELECT status, closed_at, removed_by, notes, updated_at FROM demand_requests WHERE id = $1',
    [id],
  );
  return row;
};

before(async () => {
  await retireTestAccounts();
  ids = await seedIds();
  upazila = await createUpazila(cleanup, GAZIPUR);
  farmer = track(await createFarmer(upazila, { cleanup }));
  otherFarmer = track(await createFarmer(upazila, { cleanup }));
  buyer = track(await createBuyer(cleanup, upazila));
  otherBuyer = track(await createBuyer(cleanup, upazila));
  // Audit entries refer to the moderator, so this account is retired, not deleted.
  moderator = await createAdmin(['listing_moderation']);
  users.push(moderator.id);
});

beforeEach(async () => {
  await resetRateLimits();
});

after(async () => {
  try {
    await removeChats(users);
    await removeListings([farmer.id, otherFarmer.id]);
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-41a, FR-4d, FR-2e posting a demand request', () => {
  it('needs a login and an active, approved buyer', async () => {
    const body = await demandBody(ids, upazila);
    assert.equal((await api().post('/api/v1/demand-requests').send(body)).status, 401);

    const suspended = track(await createBuyer(cleanup, upazila, { status: 'suspended' }));
    const unapproved = track(await createAccount({ cleanup, role: 'buyer' }));
    for (const [user, code] of [
      [farmer, 'FORBIDDEN'],
      [suspended, 'ACCOUNT_SUSPENDED'],
      [unapproved, 'BUYER_PROFILE_REQUIRED'],
    ]) {
      const res = await as(user, 'post', '/demand-requests').send(body);
      assert.equal(res.status, 403, code);
      assert.equal(res.body.code, code);
    }
  });

  it('checks the body', async () => {
    const empty = await as(buyer, 'post', '/demand-requests').send({});
    assert.equal(empty.status, 422);
    assert.deepEqual(fieldsIn(empty), [
      'crop_id',
      'district_id',
      'quantity',
      'required_by',
      'unit_id',
      'upazila_id',
    ]);
    for (const [overrides, field] of [
      [{ quantity: 500 }, 'quantity'],
      [{ quantity: '0' }, 'quantity'],
      [{ max_price_per_unit: '1.234' }, 'max_price_per_unit'],
      [{ required_by: '2027-02-30' }, 'required_by'],
      [{ notes: 'x'.repeat(1001) }, 'notes'],
      [{ crop_id: 2147483000 }, 'crop_id'],
      [{ unit_id: 2147483000 }, 'unit_id'],
      [{ district_id: DHAKA }, 'upazila_id'],
    ]) {
      const res = await as(buyer, 'post', '/demand-requests').send(
        await demandBody(ids, upazila, overrides),
      );
      assert.equal(res.status, 422, field);
      assert.deepEqual(fieldsIn(res), [field]);
    }
  });

  it('refuses a required-by date before today in Dhaka and accepts today', async () => {
    const past = await as(buyer, 'post', '/demand-requests').send(
      await demandBody(ids, upazila, { required_by: await dhakaDay(-1) }),
    );
    assert.equal(past.status, 422);
    assert.deepEqual(fieldsIn(past), ['required_by']);

    const today = await dhakaDay(0);
    const res = await as(buyer, 'post', '/demand-requests').send(
      await demandBody(ids, upazila, { required_by: today }),
    );
    assert.equal(res.status, 201);
    assert.equal(res.body.payload.required_by, today);
    assert.equal(res.body.payload.status, 'open');
    assert.equal(res.body.payload.quantity, '500.000');
  });

  it('masks contact details in the notes and records it (FR-41h, FR-14c)', async () => {
    const res = await as(buyer, 'post', '/demand-requests').send(
      await demandBody(ids, upazila, { notes: 'test call 01712345678 or www.example.com' }),
    );
    assert.equal(res.status, 201);
    assert.match(res.body.message, /hidden/);
    assert.equal(res.body.payload.notes, 'test call [hidden] or [hidden]');
    assert.equal((await demandRow(res.body.payload.id)).notes, 'test call [hidden] or [hidden]');
    const events = await query(
      `SELECT context, matched_kinds FROM masking_events WHERE user_id = $1 AND source_id = $2`,
      [buyer.id, res.body.payload.id],
    );
    assert.deepEqual(events, [{ context: 'demand', matched_kinds: ['url', 'phone'] }]);
  });
});

describe('FR-41b, FR-41g browsing demand requests', () => {
  it('shows farmers open requests with the business only, filtered by district and crop', async () => {
    const owner = track(await createBuyer(cleanup, upazila));
    const area = await createUpazila(cleanup, GAZIPUR);
    const open = await postDemand(owner, await demandBody(ids, area));
    const closed = await postDemand(owner, await demandBody(ids, area));
    await as(owner, 'post', `/demand-requests/${closed.id}/close`);
    // Still `open` until the job runs, but past its date.
    const lapsed = await insertDemand(owner, ids, area, await dhakaDay(-1));

    const res = await as(
      farmer,
      'get',
      `/demand-requests?district_id=${area.district_id}&crop_id=${ids.crop_id}&limit=100`,
    );
    assert.equal(res.status, 200);
    const listed = res.body.payload.items.map((item) => item.id);
    assert.ok(listed.includes(open.id));
    assert.ok(!listed.includes(closed.id));
    assert.ok(!listed.includes(lapsed));
    const item = res.body.payload.items.find((row) => row.id === open.id);
    assert.deepEqual(item.buyer, {
      id: owner.id,
      business_name: 'test_business',
      business_type: 'retailer',
    });
    assert.doesNotMatch(JSON.stringify(res.body), /mobile|email|contact_person|01700000000/);

    const elsewhere = await as(
      farmer,
      'get',
      `/demand-requests?crop_id=${ids.other_crop_id}&limit=100`,
    );
    assert.ok(!elsewhere.body.payload.items.some((row) => row.id === open.id));

    for (const user of [buyer, moderator]) {
      assert.equal((await as(user, 'get', '/demand-requests')).status, 403);
    }
    const bad = await as(farmer, 'get', '/demand-requests?district_id=x&limit=101');
    assert.equal(bad.status, 422);
    assert.deepEqual(fieldsIn(bad), ['district_id', 'limit']);
  });

  it('shows one request to its buyer and to farmers; others get 404', async () => {
    const demand = await postDemand(buyer, await demandBody(ids, upazila));
    for (const user of [buyer, farmer]) {
      const res = await as(user, 'get', `/demand-requests/${demand.id}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.payload.id, demand.id);
    }
    const stranger = await as(otherBuyer, 'get', `/demand-requests/${demand.id}`);
    assert.equal(stranger.status, 404);
    assert.equal(stranger.body.code, 'DEMAND_REQUEST_NOT_FOUND');
    assert.equal((await as(farmer, 'get', `/demand-requests/${randomUUID()}`)).status, 404);
    assert.equal((await as(moderator, 'get', `/demand-requests/${demand.id}`)).status, 403);

    // Once closed, only a farmer who offered still sees it.
    await sendOffer(farmer, demand.id, await offerBody(ids));
    await as(buyer, 'post', `/demand-requests/${demand.id}/close`);
    assert.equal((await as(farmer, 'get', `/demand-requests/${demand.id}`)).status, 200);
    assert.equal((await as(otherFarmer, 'get', `/demand-requests/${demand.id}`)).status, 404);
  });

  it('lists the buyer\'s own requests with offer counts (FR-35b, FR-41d)', async () => {
    const owner = track(await createBuyer(cleanup, upazila));
    const demand = await postDemand(owner, await demandBody(ids, upazila));
    await sendOffer(farmer, demand.id, await offerBody(ids));
    const gone = await sendOffer(otherFarmer, demand.id, await offerBody(ids));
    await as(otherFarmer, 'post', `/demand-offers/${gone.id}/withdraw`);

    const res = await as(owner, 'get', '/buyers/me/demand-requests');
    assert.equal(res.status, 200);
    assert.deepEqual(
      res.body.payload.items.map((item) => [item.id, item.offer_count]),
      [[demand.id, 1]],
    );
    assert.equal(res.body.payload.pagination.total, 1);

    const other = await as(otherBuyer, 'get', '/buyers/me/demand-requests?limit=100');
    assert.ok(!other.body.payload.items.some((item) => item.id === demand.id));
    assert.equal((await as(farmer, 'get', '/buyers/me/demand-requests')).status, 403);
  });
});

describe('FR-41g closing a request', () => {
  it('is for its buyer, happens once and stops new offers', async () => {
    const demand = await postDemand(buyer, await demandBody(ids, upazila));
    const stranger = await as(otherBuyer, 'post', `/demand-requests/${demand.id}/close`);
    assert.equal(stranger.status, 404);
    assert.equal((await as(farmer, 'post', `/demand-requests/${demand.id}/close`)).status, 403);
    assert.equal((await demandRow(demand.id)).status, 'open');

    const res = await as(buyer, 'post', `/demand-requests/${demand.id}/close`);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.status, 'closed');
    assert.ok(res.body.payload.closed_at);
    const again = await as(buyer, 'post', `/demand-requests/${demand.id}/close`);
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'DEMAND_REQUEST_NOT_OPEN');

    const offer = await as(farmer, 'post', `/demand-requests/${demand.id}/offers`).send(
      await offerBody(ids),
    );
    assert.equal(offer.status, 409);
    assert.equal(offer.body.code, 'DEMAND_REQUEST_NOT_OPEN');
  });
});

describe('FR-41g job: expire demand requests', () => {
  it('expires only past dates, and is safe to run twice and in parallel', async () => {
    const owner = track(await createBuyer(cleanup, upazila));
    const yesterday = await dhakaDay(-1);
    const stale = [];
    for (let i = 0; i < 3; i += 1) {
      stale.push(await insertDemand(owner, ids, upazila, yesterday));
    }
    const today = await insertDemand(owner, ids, upazila, await dhakaDay(0));
    const closed = await insertDemand(owner, ids, upazila, yesterday, 'closed');

    // A row someone else holds is skipped, not waited for.
    await withTx(async (client) => {
      await client.query('SELECT id FROM demand_requests WHERE id = $1 FOR UPDATE', [stale[0]]);
      await runExpireDemandRequestsJob();
      assert.equal((await demandRow(stale[0])).status, 'open');
      assert.equal((await demandRow(stale[1])).status, 'expired');
    });

    const counts = await Promise.all([runExpireDemandRequestsJob(), runExpireDemandRequestsJob()]);
    assert.ok(counts[0] + counts[1] >= 1);
    for (const id of stale) {
      assert.equal((await demandRow(id)).status, 'expired');
    }
    assert.equal((await demandRow(today)).status, 'open');
    assert.equal((await demandRow(closed)).status, 'closed');

    const before = await demandRow(stale[1]);
    assert.equal(await runExpireDemandRequestsJob(), 0);
    assert.deepEqual(await demandRow(stale[1]), before);

    const offer = await as(farmer, 'post', `/demand-requests/${stale[1]}/offers`).send(
      await offerBody(ids),
    );
    assert.equal(offer.status, 409);
  });
});

describe('FR-41i, FR-36h removing a request', () => {
  it('needs an admin with listing_moderation and a reason', async () => {
    const demand = await postDemand(buyer, await demandBody(ids, upazila));
    const path = `/admin/demand-requests/${demand.id}/remove`;
    for (const user of await createRefusedCallers(cleanup, 'listing_moderation')) {
      users.push(user.id);
      assert.equal((await as(user, 'post', path).send({ reason: 'test_reason' })).status, 403);
    }
    const noReason = await as(moderator, 'post', path).send({});
    assert.equal(noReason.status, 422);
    assert.deepEqual(fieldsIn(noReason), ['reason']);
    const missing = await as(moderator, 'post', `/admin/demand-requests/${randomUUID()}/remove`)
      .send({ reason: 'test_reason' });
    assert.equal(missing.status, 404);
    assert.equal((await demandRow(demand.id)).status, 'open');
  });

  it('removes the request and its live offers, with an audit entry and notices', async () => {
    const demand = await postDemand(buyer, await demandBody(ids, upazila));
    const offer = await sendOffer(farmer, demand.id, await offerBody(ids));
    const path = `/admin/demand-requests/${demand.id}/remove`;

    const res = await as(moderator, 'post', path).send({ reason: 'test_spam' });
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.status, 'removed');
    assert.equal(res.body.payload.removed_by, moderator.id);
    const [row] = await query('SELECT status FROM demand_offers WHERE id = $1', [offer.id]);
    assert.equal(row.status, 'removed');

    const [audit] = await auditOf('demand_request', demand.id);
    assert.equal(audit.action, 'demand_request.remove');
    assert.equal(audit.reason, 'test_spam');
    assert.deepEqual(audit.new_values.removed_offer_ids, [offer.id]);
    assert.equal((await noticesOf(buyer.id, 'demand_request.removed', demand.id)).length, 1);
    assert.equal((await noticesOf(farmer.id, 'demand_offer.removed', offer.id)).length, 1);

    assert.equal((await as(farmer, 'get', `/demand-requests/${demand.id}`)).status, 404);
    assert.equal((await as(buyer, 'get', `/demand-offers/${offer.id}`)).status, 404);
    const again = await as(moderator, 'post', path).send({ reason: 'test_spam' });
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'DEMAND_REQUEST_ALREADY_REMOVED');
  });
});
