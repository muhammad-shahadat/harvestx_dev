// FR-15a, FR-15b, FR-14e, FR-36c, FR-36h, FR-37a, FR-41i: reports and the staff queue.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as, createUpazila, GAZIPUR } from './helpers/data.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { auditOf, createRefusedCallers } from './helpers/admin.js';
import {
  createFarmer,
  createListing,
  listingBody,
  makeLive,
  removeListings,
  seedIds,
} from './helpers/listings.js';
import { createBuyer, createOffer, removeChats, sendText, startChat } from './helpers/chat.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';

const cleanup = createCleanup();
const users = [];
let ids;
let upazila;
let farmer;
let buyer;
let outsider;
let admin;
let liveListing;
let draftListing;
let chat;
let farmerMessage;
let buyerMessage;

const track = (user) => {
  users.push(user.id);
  return user;
};

const report = (user, body) => as(user, 'post', '/reports').send({ reason: 'abusive', ...body });

const newReport = async (user, body) => {
  const res = await report(user, body);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.payload;
};

before(async () => {
  await retireTestAccounts();
  ids = await seedIds();
  upazila = await createUpazila(cleanup, GAZIPUR);
  farmer = track(await createFarmer(upazila, { cleanup }));
  buyer = track(await createBuyer(cleanup, upazila));
  outsider = track(await createBuyer(cleanup, upazila));
  // Staff rows are referenced by audit entries, so they are retired, not deleted.
  admin = await createAdmin(['reports']);
  liveListing = await createListing(farmer, listingBody(ids, upazila));
  await makeLive(liveListing.id);
  draftListing = await createListing(farmer, listingBody(ids, upazila));
  chat = await startChat(buyer, { listing_id: liveListing.id });
  farmerMessage = (await sendText(farmer, chat.id, 'rude words')).body.payload;
  buyerMessage = (await sendText(buyer, chat.id, 'hello')).body.payload;
});

beforeEach(async () => {
  await resetRateLimits();
});

after(async () => {
  try {
    await removeChats(users);
    await removeListings([farmer.id]);
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-15a reporting', () => {
  it('needs a login', async () => {
    const res = await api()
      .post('/api/v1/reports')
      .send({ target_type: 'user', target_id: farmer.id, reason: 'spam' });
    assert.equal(res.status, 401);
  });

  it('checks the body', async () => {
    const cases = [
      [{ target_type: 'order', target_id: randomUUID() }, 'target_type'],
      [{ target_type: 'message', target_id: randomUUID() }, 'target_id'],
      [{ target_type: 'user', target_id: '12' }, 'target_id'],
      [{ target_type: 'user', target_id: farmer.id, reason: 'boring' }, 'reason'],
      [{ target_type: 'user', target_id: farmer.id, note: 'x'.repeat(1001) }, 'note'],
    ];
    for (const [body, field] of cases) {
      const res = await report(buyer, body);
      assert.equal(res.status, 422, JSON.stringify(body));
      assert.ok(res.body.errors.some((error) => error.field === field), field);
    }
  });

  it('accepts every kind of target the reporter can see', async () => {
    const { demandId, offerId } = await createOffer(buyer, farmer, ids, upazila);
    const cases = [
      [buyer, 'listing', liveListing.id],
      [buyer, 'message', farmerMessage.id],
      [buyer, 'user', farmer.id],
      [buyer, 'demand_offer', offerId],
      [farmer, 'demand_request', demandId],
    ];
    for (const [user, type, id] of cases) {
      const created = await newReport(user, { target_type: type, target_id: id, note: 'test_note' });
      assert.equal(created.target_type, type);
      assert.equal(created.target_id, String(id));
      assert.equal(created.status, 'open');
      assert.equal(created.note, 'test_note');
    }
  });

  it('answers 404 for what the reporter cannot see', async () => {
    const otherBuyer = track(await createBuyer(cleanup, upazila));
    const { demandId, offerId } = await createOffer(otherBuyer, farmer, ids, upazila);
    const cases = [
      // A message in somebody else's chat.
      [outsider, 'message', farmerMessage.id],
      // A listing that is not live, about which the reporter has no chat.
      [outsider, 'listing', draftListing.id],
      // Offers are only shown to the buyer of the request.
      [buyer, 'demand_offer', offerId],
      // Requests are shown to farmers, not to other buyers.
      [buyer, 'demand_request', demandId],
      [buyer, 'user', randomUUID()],
      [buyer, 'message', '999999999999'],
    ];
    for (const [user, type, id] of cases) {
      const res = await report(user, { target_type: type, target_id: id });
      assert.equal(res.status, 404, `${type} ${id}`);
      assert.equal(res.body.code, 'REPORT_TARGET_NOT_FOUND');
    }
  });

  it('refuses reports on yourself or your own content', async () => {
    for (const [user, type, id] of [
      [buyer, 'user', buyer.id],
      [buyer, 'message', buyerMessage.id],
      [farmer, 'listing', liveListing.id],
    ]) {
      const res = await report(user, { target_type: type, target_id: id });
      assert.equal(res.status, 422, type);
      assert.equal(res.body.errors[0].field, 'target_id');
    }
  });

  it('shows the reporter only their own reports', async () => {
    const reporter = track(await createBuyer(cleanup, upazila));
    const mine = await newReport(reporter, { target_type: 'user', target_id: farmer.id });
    await newReport(outsider, { target_type: 'user', target_id: farmer.id });
    const res = await as(reporter, 'get', '/users/me/reports');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.payload.items.map((item) => item.id), [mine.id]);
    assert.equal(res.body.payload.pagination.total, 1);
  });

  it('limits reports per account', async () => {
    const reporter = track(await createBuyer(cleanup, upazila));
    for (let i = 0; i < 10; i += 1) {
      await newReport(reporter, { target_type: 'user', target_id: farmer.id });
    }
    const res = await report(reporter, { target_type: 'user', target_id: farmer.id });
    assert.equal(res.status, 429);
  });
});

describe('FR-36c staff queue', () => {
  it('refuses callers without the reports permission', async () => {
    const created = await newReport(buyer, { target_type: 'user', target_id: farmer.id });
    const conversationPath = `/admin/conversations/${chat.id}/transcript-accesses`;
    for (const caller of [buyer, ...(await createRefusedCallers(cleanup, 'reports'))]) {
      for (const [method, path] of [
        ['get', '/admin/reports'],
        ['get', `/admin/reports/${created.id}`],
        ['post', `/admin/reports/${created.id}/start-review`],
        ['post', `/admin/reports/${created.id}/resolve`],
        ['get', '/admin/masking-events'],
        ['post', conversationPath],
      ]) {
        assert.equal((await as(caller, method, path)).status, 403, path);
      }
    }
  });

  it('lists the queue oldest first, with filters', async () => {
    const created = await newReport(buyer, { target_type: 'message', target_id: farmerMessage.id });
    const res = await as(admin, 'get', '/admin/reports?status=open&target_type=message&limit=100');
    assert.equal(res.status, 200);
    const items = res.body.payload.items;
    assert.ok(items.some((item) => item.id === created.id));
    assert.ok(items.every((item) => item.status === 'open' && item.target_type === 'message'));
    const times = items.map((item) => Date.parse(item.created_at));
    assert.deepEqual(times, [...times].sort((a, b) => a - b));
    assert.equal((await as(admin, 'get', '/admin/reports?status=closed')).status, 422);
  });

  it('shows a reported message alone, not the chat around it', async () => {
    const created = await newReport(buyer, { target_type: 'message', target_id: farmerMessage.id });
    const res = await as(admin, 'get', `/admin/reports/${created.id}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.target.id, farmerMessage.id);
    assert.equal(res.body.payload.target.body, 'rude words');
    assert.equal(JSON.stringify(res.body.payload).includes('hello'), false);
    assert.equal(res.body.payload.reporter.id, buyer.id);
    assert.equal((await as(admin, 'get', `/admin/reports/${randomUUID()}`)).status, 404);
  });

  it('moves a report through review to an outcome, once', async () => {
    const created = await newReport(buyer, { target_type: 'listing', target_id: liveListing.id });
    const review = await as(admin, 'post', `/admin/reports/${created.id}/start-review`);
    assert.equal(review.status, 200);
    assert.equal(review.body.payload.status, 'under_review');
    const twice = await as(admin, 'post', `/admin/reports/${created.id}/start-review`);
    assert.equal(twice.status, 409);
    assert.equal(twice.body.code, 'INVALID_REPORT_STATE');

    const invalid = await as(admin, 'post', `/admin/reports/${created.id}/resolve`).send({
      status: 'open',
      outcome: '',
    });
    assert.equal(invalid.status, 422);

    const resolve = await as(admin, 'post', `/admin/reports/${created.id}/resolve`).send({
      status: 'action_taken',
      outcome: 'test_listing removed',
    });
    assert.equal(resolve.status, 200);
    assert.equal(resolve.body.payload.status, 'action_taken');
    assert.equal(resolve.body.payload.outcome, 'test_listing removed');
    assert.ok(resolve.body.payload.handled_at);

    const [audit] = await auditOf('report', created.id);
    assert.equal(audit.action, 'report.resolve');
    assert.equal(audit.actor_id, admin.id);
    assert.deepEqual(audit.old_values, { status: 'under_review', outcome: null });
    assert.deepEqual(audit.new_values, { status: 'action_taken', outcome: 'test_listing removed' });

    const notices = await query(
      `SELECT params FROM notifications
        WHERE user_id = $1 AND type = 'report.resolved' AND entity_id = $2`,
      [buyer.id, created.id],
    );
    assert.deepEqual(notices.map((row) => row.params), [{ status: 'action_taken' }]);

    const mine = await as(buyer, 'get', '/users/me/reports?limit=100');
    const seen = mine.body.payload.items.find((item) => item.id === created.id);
    assert.equal(seen.outcome, 'test_listing removed');

    const again = await as(admin, 'post', `/admin/reports/${created.id}/resolve`).send({
      status: 'dismissed',
      outcome: 'test_changed my mind',
    });
    assert.equal(again.status, 409);
  });

  it('lets only one of two parallel resolutions through', async () => {
    const created = await newReport(buyer, { target_type: 'user', target_id: farmer.id });
    const results = await Promise.all(
      ['action_taken', 'dismissed'].map((status) =>
        as(admin, 'post', `/admin/reports/${created.id}/resolve`).send({
          status,
          outcome: `test_${status}`,
        }),
      ),
    );
    assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
    assert.equal((await auditOf('report', created.id)).length, 1);
  });
});

describe('FR-14e repeated masking', () => {
  it('counts masking events per user', async () => {
    const offender = track(await createBuyer(cleanup, upazila));
    const own = await startChat(offender, { listing_id: liveListing.id });
    await sendText(offender, own.id, 'call 01712345678');
    await sendText(offender, own.id, 'mail x@example.com');
    await sendText(offender, own.id, 'no contact here');

    const res = await as(admin, 'get', `/admin/masking-events?user_id=${offender.id}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.pagination.total, 1);
    const [row] = res.body.payload.items;
    assert.equal(row.user_id, offender.id);
    assert.equal(row.event_count, 2);
    assert.deepEqual(row.kinds, ['email', 'phone']);
    assert.deepEqual(row.contexts, ['message']);

    const future = await as(admin, 'get', `/admin/masking-events?user_id=${offender.id}&since=2099-01-01T00:00:00Z`);
    assert.equal(future.body.payload.pagination.total, 0);
    assert.equal((await as(admin, 'get', '/admin/masking-events?since=yesterday')).status, 422);
  });
});
