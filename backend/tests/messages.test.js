// FR-13d, FR-14a, FR-14b, FR-14d, FR-14e, FR-15c, FR-37a, FR-40c: sending chat messages.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as, createUpazila, GAZIPUR } from './helpers/data.js';
import { retireTestAccounts } from './helpers/staff.js';
import {
  createFarmer,
  createListing,
  listingBody,
  makeLive,
  removeListings,
  seedIds,
} from './helpers/listings.js';
import { createBuyer, removeChats, sendText, startChat } from './helpers/chat.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';

const cleanup = createCleanup();
const users = [];
let upazila;
let farmer;
let listing;

const track = (user) => {
  users.push(user.id);
  return user;
};

// A fresh buyer and thread per test, so unread state and blocks never leak between tests.
const newChat = async () => {
  const buyer = track(await createBuyer(cleanup, upazila));
  const chat = await startChat(buyer, { listing_id: listing.id });
  return { buyer, chat };
};

const storedMessage = async (id) => {
  const [row] = await query('SELECT body, was_masked, sender_id FROM messages WHERE id = $1', [id]);
  return row;
};

const maskingEventsFor = (messageId) =>
  query(
    `SELECT user_id, context, source_id, matched_kinds
       FROM masking_events
      WHERE context = 'message' AND source_id = $1`,
    [String(messageId)],
  );

const notificationsFor = (userId, conversationId) =>
  query(
    `SELECT id, read_at, params
       FROM notifications
      WHERE user_id = $1 AND type = 'message.received' AND entity_id = $2
      ORDER BY id`,
    [userId, conversationId],
  );

before(async () => {
  await retireTestAccounts();
  const ids = await seedIds();
  upazila = await createUpazila(cleanup, GAZIPUR);
  farmer = track(await createFarmer(upazila, { cleanup }));
  listing = await createListing(farmer, listingBody(ids, upazila));
  await makeLive(listing.id);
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

describe('FR-14a phone numbers in Bengali digits', () => {
  // Bengali digits are U+09E6 to U+09EF.
  const BENGALI_DIGIT_RUN = /[০-৯]{3,}/u;

  for (const number of [
    '০১৭১২৩৪৫৬৭৮',
    '০১৭-১২৩৪-৫৬৭৮',
    '+৮৮০ ১৭১২ ৩৪৫৬৭৮',
    '৮৮০১৭১২৩৪৫৬৭৮',
    '০১৭১২ 345 678',
    '০ ১ ৭ ১ ২ ৩ ৪ ৫ ৬ ৭ ৮',
  ]) {
    it(`masks ${number} before it is stored`, async () => {
      const { buyer, chat } = await newChat();
      const res = await sendText(buyer, chat.id, `আমার নম্বর ${number} এ ফোন দিন`);

      assert.equal(res.status, 201);
      assert.equal(res.body.message, 'Message sent; contact details or links were hidden');
      assert.equal(res.body.payload.was_masked, true);
      assert.equal(res.body.payload.body, 'আমার নম্বর [hidden] এ ফোন দিন');

      const row = await storedMessage(res.body.payload.id);
      assert.equal(row.was_masked, true);
      assert.equal(row.body, 'আমার নম্বর [hidden] এ ফোন দিন');
      assert.equal(BENGALI_DIGIT_RUN.test(row.body), false);
      assert.equal(/\d{3,}/.test(row.body), false);

      const events = await maskingEventsFor(res.body.payload.id);
      assert.equal(events.length, 1);
      assert.equal(events[0].user_id, buyer.id);
      assert.deepEqual(events[0].matched_kinds, ['phone']);
    });
  }

  it('also masks the farmer\'s replies', async () => {
    const { chat } = await newChat();
    const res = await sendText(farmer, chat.id, 'কল করুন ০১৮১২-৩৪৫৬৭৮');
    assert.equal(res.status, 201);
    assert.equal(res.body.payload.body, 'কল করুন [hidden]');
    assert.equal((await maskingEventsFor(res.body.payload.id))[0].user_id, farmer.id);
  });

  it('keeps Bengali quantities, prices and dates', async () => {
    const { buyer, chat } = await newChat();
    const text = '১২০০ কেজি, দাম ৫৫ টাকা, ডেলিভারি ২০২৭-০১-১৫';
    const res = await sendText(buyer, chat.id, text);
    assert.equal(res.status, 201);
    assert.equal(res.body.message, 'Message sent');
    assert.equal(res.body.payload.was_masked, false);
    assert.equal((await storedMessage(res.body.payload.id)).body, text);
    assert.equal((await maskingEventsFor(res.body.payload.id)).length, 0);
  });
});

describe('FR-14b links and emails', () => {
  it('masks them and records every kind once', async () => {
    const { buyer, chat } = await newChat();
    const res = await sendText(
      buyer,
      chat.id,
      'mail me at seller@example.com or see https://example.com/shop or wa.me/8801712345678',
    );
    assert.equal(res.status, 201);
    assert.equal(
      res.body.payload.body,
      'mail me at [hidden] or see [hidden] or [hidden]',
    );
    const [event] = await maskingEventsFor(res.body.payload.id);
    assert.deepEqual(event.matched_kinds.sort(), ['email', 'url']);
  });
});

describe('FR-13d message validation', () => {
  it('refuses an empty, overlong or non-text body', async () => {
    const { buyer, chat } = await newChat();
    for (const body of ['', '   ', 'x'.repeat(2001), 42, null]) {
      const res = await as(buyer, 'post', `/conversations/${chat.id}/messages`).send({ body });
      assert.equal(res.status, 422, String(body).slice(0, 20));
      assert.equal(res.body.errors[0].field, 'body');
    }
    const longest = await sendText(buyer, chat.id, 'ক'.repeat(2000));
    assert.equal(longest.status, 201);
  });

  it('keeps line breaks', async () => {
    const { buyer, chat } = await newChat();
    const res = await sendText(buyer, chat.id, 'line one\nline two');
    assert.equal(res.status, 201);
    assert.equal(res.body.payload.body, 'line one\nline two');
  });
});

describe('FR-15c blocked users cannot continue a chat', () => {
  it('refuses messages in both directions until unblocked', async () => {
    const { buyer, chat } = await newChat();
    assert.equal((await sendText(buyer, chat.id, 'before')).status, 201);

    const block = await as(farmer, 'put', `/users/me/blocks/${buyer.id}`);
    assert.equal(block.status, 200);

    for (const [sender, text] of [
      [buyer, 'from the blocked side'],
      [farmer, 'from the blocker'],
    ]) {
      const res = await sendText(sender, chat.id, text);
      assert.equal(res.status, 403);
      assert.equal(res.body.code, 'CHAT_BLOCKED');
    }
    const detail = await as(buyer, 'get', `/conversations/${chat.id}`);
    assert.equal(detail.body.payload.can_send, false);
    assert.equal(detail.body.payload.blocked_by_me, false);

    // History stays readable (FR-15d).
    const history = await as(buyer, 'get', `/conversations/${chat.id}/messages`);
    assert.deepEqual(history.body.payload.items.map((m) => m.body), ['before']);

    assert.equal((await as(farmer, 'delete', `/users/me/blocks/${buyer.id}`)).status, 200);
    assert.equal((await sendText(buyer, chat.id, 'after')).status, 201);
  });

  it('orders a block and a message sent at the same moment', async () => {
    const { buyer, chat } = await newChat();
    // The conversation lock puts them in one order: the message is either stored before the
    // block or refused, never stored and reported refused, or the other way round.
    const [block, send] = await Promise.all([
      as(farmer, 'put', `/users/me/blocks/${buyer.id}`),
      sendText(buyer, chat.id, 'racing the block'),
    ]);
    assert.equal(block.status, 200);
    assert.ok([201, 403].includes(send.status), String(send.status));
    const stored = await query('SELECT id FROM messages WHERE conversation_id = $1', [chat.id]);
    assert.equal(stored.length, send.status === 201 ? 1 : 0);
    assert.equal((await sendText(buyer, chat.id, 'after the block')).status, 403);
  });
});

describe('FR-37a message notifications', () => {
  it('sends one notice per unread run, and reading clears it', async () => {
    const { buyer, chat } = await newChat();
    await sendText(buyer, chat.id, 'first');
    await sendText(buyer, chat.id, 'second');

    let notices = await notificationsFor(farmer.id, chat.id);
    assert.equal(notices.length, 1);
    assert.equal(notices[0].params.conversation_id, chat.id);
    assert.equal(notices[0].params.sender_id, buyer.id);
    // The text itself never goes into a notification.
    assert.equal(JSON.stringify(notices[0].params).includes('first'), false);
    // The sender gets no notice about their own messages.
    assert.equal((await notificationsFor(buyer.id, chat.id)).length, 0);

    assert.equal((await as(farmer, 'post', `/conversations/${chat.id}/read`)).status, 200);
    notices = await notificationsFor(farmer.id, chat.id);
    assert.ok(notices[0].read_at);

    await sendText(buyer, chat.id, 'third');
    notices = await notificationsFor(farmer.id, chat.id);
    assert.equal(notices.length, 2);
    assert.equal(notices[1].read_at, null);
  });
});

describe('FR-40c chat rate limit', () => {
  it('limits messages per account', async () => {
    const { buyer, chat } = await newChat();
    const other = await newChat();
    // Refused bodies still count, which keeps this test quick.
    for (let i = 0; i < 30; i += 1) {
      const res = await as(buyer, 'post', `/conversations/${chat.id}/messages`).send({ body: '' });
      assert.equal(res.status, 422);
    }
    const limited = await sendText(buyer, chat.id, 'one too many');
    assert.equal(limited.status, 429);
    assert.equal(limited.body.code, 'RATE_LIMITED');
    // Another account on the same address is not affected.
    assert.equal((await sendText(other.buyer, other.chat.id, 'fine')).status, 201);
  });
});
