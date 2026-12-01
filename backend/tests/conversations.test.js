// FR-13, FR-4d, FR-2e, FR-15c, FR-40g, FR-41e: starting, listing and reading chats.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as, createUpazila, GAZIPUR } from './helpers/data.js';
import { createAccount, retireTestAccounts } from './helpers/staff.js';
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
let otherBuyer;
let liveListing;
let draftListing;

const track = (user) => {
  users.push(user.id);
  return user;
};

before(async () => {
  await retireTestAccounts();
  ids = await seedIds();
  upazila = await createUpazila(cleanup, GAZIPUR);
  farmer = track(await createFarmer(upazila, { cleanup }));
  buyer = track(await createBuyer(cleanup, upazila));
  otherBuyer = track(await createBuyer(cleanup, upazila));
  liveListing = await createListing(farmer, listingBody(ids, upazila, { asking_price: '45.50' }));
  await makeLive(liveListing.id);
  draftListing = await createListing(farmer, listingBody(ids, upazila));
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

describe('FR-13a, FR-13b, FR-13c, FR-4d, FR-2e starting a chat', () => {
  it('needs a login', async () => {
    const res = await api().post('/api/v1/conversations').send({ listing_id: liveListing.id });
    assert.equal(res.status, 401);
  });

  it('refuses everyone but an active, approved buyer', async () => {
    const generalUser = track(await createAccount({ cleanup }));
    const suspended = track(await createBuyer(cleanup, upazila, { status: 'suspended' }));
    const unapproved = track(await createAccount({ cleanup, role: 'buyer' }));
    const cases = [
      [generalUser, 'FORBIDDEN'],
      [farmer, 'FORBIDDEN'],
      [suspended, 'ACCOUNT_SUSPENDED'],
      [unapproved, 'BUYER_PROFILE_REQUIRED'],
    ];
    for (const [user, code] of cases) {
      const res = await as(user, 'post', '/conversations').send({ listing_id: liveListing.id });
      assert.equal(res.status, 403, code);
      assert.equal(res.body.code, code);
    }
  });

  it('checks the body', async () => {
    for (const body of [
      {},
      { listing_id: liveListing.id, offer_id: randomUUID() },
      { listing_id: 'not-a-uuid' },
      { listing_id: null, offer_id: null },
    ]) {
      const res = await as(buyer, 'post', '/conversations').send(body);
      assert.equal(res.status, 422, JSON.stringify(body));
      assert.equal(res.body.code, 'VALIDATION_FAILED');
    }
  });

  it('only starts from a live listing', async () => {
    for (const listingId of [draftListing.id, randomUUID()]) {
      const res = await as(buyer, 'post', '/conversations').send({ listing_id: listingId });
      assert.equal(res.status, 404);
      assert.equal(res.body.code, 'LISTING_NOT_FOUND');
    }
  });

  it('starts once and then returns the same thread', async () => {
    const first = await as(buyer, 'post', '/conversations').send({ listing_id: liveListing.id });
    assert.equal(first.status, 201);
    const chat = first.body.payload;
    assert.equal(chat.listing_id, liveListing.id);
    assert.equal(chat.my_role, 'buyer');
    assert.equal(chat.counterpart.id, farmer.id);
    assert.equal(chat.can_send, true);
    assert.equal(chat.blocked_me, undefined);
    // No contact details of the other party (FR-1f).
    assert.equal(JSON.stringify(chat).includes('mobile'), false);
    assert.equal(JSON.stringify(chat).includes('email'), false);

    const again = await as(buyer, 'post', '/conversations').send({ listing_id: liveListing.id });
    assert.equal(again.status, 200);
    assert.equal(again.body.payload.id, chat.id);
  });

  it('makes one thread when two starts race', async () => {
    const racer = track(await createBuyer(cleanup, upazila));
    const results = await Promise.all(
      [1, 2, 3].map(() => as(racer, 'post', '/conversations').send({ listing_id: liveListing.id })),
    );
    assert.deepEqual(results.map((res) => res.status).sort(), [200, 200, 201]);
    assert.equal(new Set(results.map((res) => res.body.payload.id)).size, 1);
    const rows = await query('SELECT id FROM conversations WHERE buyer_id = $1', [racer.id]);
    assert.equal(rows.length, 1);
  });

  it('refuses a chat across a block, in either direction', async () => {
    const blocker = track(await createBuyer(cleanup, upazila));
    const blocked = track(await createBuyer(cleanup, upazila));
    await query('INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)', [blocker.id, farmer.id]);
    await query('INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)', [farmer.id, blocked.id]);
    for (const user of [blocker, blocked]) {
      const res = await as(user, 'post', '/conversations').send({ listing_id: liveListing.id });
      assert.equal(res.status, 403);
      assert.equal(res.body.code, 'CHAT_BLOCKED');
    }
    await query('DELETE FROM user_blocks WHERE blocker_id = $1 OR blocked_id = $2', [blocker.id, blocked.id]);
  });
});

describe('FR-41e chat from an offer', () => {
  it('starts from the buyer\'s own offer and locks it', async () => {
    const { offerId } = await createOffer(buyer, farmer, ids, upazila);
    const res = await as(buyer, 'post', '/conversations').send({ offer_id: offerId });
    assert.equal(res.status, 201);
    assert.equal(res.body.payload.offer_id, offerId);
    assert.equal(res.body.payload.offer.status, 'locked');
    const [offer] = await query('SELECT status, locked_at FROM demand_offers WHERE id = $1', [offerId]);
    assert.equal(offer.status, 'locked');
    assert.ok(offer.locked_at);
  });

  it('hides another buyer\'s offer', async () => {
    const { offerId } = await createOffer(otherBuyer, farmer, ids, upazila);
    const res = await as(buyer, 'post', '/conversations').send({ offer_id: offerId });
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'OFFER_NOT_FOUND');
    const [offer] = await query('SELECT status FROM demand_offers WHERE id = $1', [offerId]);
    assert.equal(offer.status, 'active');
  });

  it('refuses a withdrawn offer', async () => {
    const { offerId } = await createOffer(buyer, farmer, ids, upazila);
    await query(`UPDATE demand_offers SET status = 'withdrawn' WHERE id = $1`, [offerId]);
    const res = await as(buyer, 'post', '/conversations').send({ offer_id: offerId });
    assert.equal(res.status, 404);
  });
});

describe('FR-13e, FR-40g reading chats', () => {
  let chat;
  let outsider;

  before(async () => {
    chat = await startChat(buyer, { listing_id: liveListing.id });
    outsider = track(await createBuyer(cleanup, upazila));
  });

  it('lists only the caller\'s threads, with unread counts', async () => {
    const reader = track(await createBuyer(cleanup, upazila));
    const own = await startChat(reader, { listing_id: liveListing.id });
    await sendText(farmer, own.id, 'hello');
    await sendText(farmer, own.id, 'still there?');

    const res = await as(reader, 'get', '/conversations');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.payload.items.map((item) => item.id), [own.id]);
    assert.equal(res.body.payload.items[0].unread_count, 2);
    assert.equal(res.body.payload.pagination.total, 1);

    const read = await as(reader, 'post', `/conversations/${own.id}/read`);
    assert.equal(read.status, 200);
    const after = await as(reader, 'get', '/conversations');
    assert.equal(after.body.payload.items[0].unread_count, 0);

    // The farmer's own messages are never unread for the farmer.
    const farmerView = await as(farmer, 'get', '/conversations?limit=100');
    const item = farmerView.body.payload.items.find((row) => row.id === own.id);
    assert.equal(item.my_role, 'farmer');
    assert.equal(item.unread_count, 0);
  });

  it('refuses the list to roles that cannot chat', async () => {
    const generalUser = track(await createAccount({ cleanup }));
    assert.equal((await as(generalUser, 'get', '/conversations')).status, 403);
  });

  it('shows the thread to both parties', async () => {
    for (const user of [buyer, farmer]) {
      const res = await as(user, 'get', `/conversations/${chat.id}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.payload.can_send, true);
      assert.equal(res.body.payload.listing.is_live, true);
    }
  });

  it('answers 404 to anyone else, for every chat route', async () => {
    const routes = [
      ['get', `/conversations/${chat.id}`],
      ['get', `/conversations/${chat.id}/messages`],
      ['post', `/conversations/${chat.id}/read`],
      ['get', `/conversations/${chat.id}/order-draft`],
    ];
    for (const [method, path] of routes) {
      const res = await as(outsider, method, path);
      assert.equal(res.status, 404, path);
      assert.equal(res.body.code, 'CONVERSATION_NOT_FOUND');
    }
    const send = await sendText(outsider, chat.id, 'let me in');
    assert.equal(send.status, 404);
    const [{ count }] = await query(
      'SELECT count(*)::int AS count FROM messages WHERE sender_id = $1',
      [outsider.id],
    );
    assert.equal(count, 0);
  });

  it('answers 404 for a conversation that does not exist, and 422 for a bad id', async () => {
    assert.equal((await as(buyer, 'get', `/conversations/${randomUUID()}`)).status, 404);
    assert.equal((await as(buyer, 'get', '/conversations/nope')).status, 422);
  });

  it('pages messages newest first with a cursor', async () => {
    const pager = track(await createBuyer(cleanup, upazila));
    const own = await startChat(pager, { listing_id: liveListing.id });
    for (const text of ['one', 'two', 'three']) {
      assert.equal((await sendText(pager, own.id, text)).status, 201);
    }
    const first = await as(pager, 'get', `/conversations/${own.id}/messages?limit=2`);
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.payload.items.map((m) => m.body), ['three', 'two']);
    const cursor = first.body.payload.next_cursor;
    assert.ok(cursor);
    const second = await as(farmer, 'get', `/conversations/${own.id}/messages?limit=2&cursor=${cursor}`);
    assert.deepEqual(second.body.payload.items.map((m) => m.body), ['one']);
    assert.equal(second.body.payload.next_cursor, null);
    assert.equal(
      (await as(pager, 'get', `/conversations/${own.id}/messages?cursor=abc`)).status,
      422,
    );
  });
});

describe('FR-13g order draft', () => {
  it('prefills the listing and asking price for the buyer only', async () => {
    const chat = await startChat(buyer, { listing_id: liveListing.id });
    const res = await as(buyer, 'get', `/conversations/${chat.id}/order-draft`);
    assert.equal(res.status, 200);
    const draft = res.body.payload;
    assert.equal(draft.listing_id, liveListing.id);
    assert.equal(draft.asking_price, '45.50');
    assert.equal(draft.available_quantity, '100.000');
    assert.equal(draft.unit_code, 'kg');
    assert.equal(draft.quantity, null);
    assert.equal(draft.proposed_price, null);

    const farmerView = await as(farmer, 'get', `/conversations/${chat.id}/order-draft`);
    assert.equal(farmerView.status, 404);
  });

  it('needs a linked listing for an offer chat', async () => {
    const { offerId } = await createOffer(buyer, farmer, ids, upazila);
    const chat = await startChat(buyer, { offer_id: offerId });
    const res = await as(buyer, 'get', `/conversations/${chat.id}/order-draft`);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'OFFER_LISTING_REQUIRED');

    await query('UPDATE demand_offers SET listing_id = $2 WHERE id = $1', [offerId, liveListing.id]);
    const linked = await as(buyer, 'get', `/conversations/${chat.id}/order-draft`);
    assert.equal(linked.status, 200);
    assert.equal(linked.body.payload.listing_id, liveListing.id);
    assert.equal(linked.body.payload.offer.price_per_unit, '42.50');

    await query('UPDATE demand_offers SET listing_id = $2 WHERE id = $1', [offerId, draftListing.id]);
    const notLive = await as(buyer, 'get', `/conversations/${chat.id}/order-draft`);
    assert.equal(notLive.status, 409);
    assert.equal(notLive.body.code, 'LISTING_NOT_AVAILABLE');
  });
});
