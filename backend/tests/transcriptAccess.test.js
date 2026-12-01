// FR-13f, FR-36h, FR-40g: staff read a chat only through an open linked case, and every read is
// audited.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as, createUpazila, GAZIPUR } from './helpers/data.js';
import { createAdmin, retireTestAccounts } from './helpers/staff.js';
import { auditOf } from './helpers/admin.js';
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
let farmer;
let buyer;
let otherBuyer;
let admin;
let chat;
let otherChat;
let messages;
let reportId;
let otherReportId;

const REASON = 'test_checking the reported abuse';

const track = (user) => {
  users.push(user.id);
  return user;
};

const readTranscript = (conversationId, body) =>
  as(admin, 'post', `/admin/conversations/${conversationId}/transcript-accesses`).send(body);

const reportMessage = async (reporter, messageId) => {
  const res = await as(reporter, 'post', '/reports').send({
    target_type: 'message',
    target_id: messageId,
    reason: 'abusive',
  });
  assert.equal(res.status, 201);
  return res.body.payload.id;
};

before(async () => {
  await retireTestAccounts();
  const ids = await seedIds();
  const upazila = await createUpazila(cleanup, GAZIPUR);
  farmer = track(await createFarmer(upazila, { cleanup }));
  buyer = track(await createBuyer(cleanup, upazila));
  otherBuyer = track(await createBuyer(cleanup, upazila));
  admin = await createAdmin(['reports']);
  const listing = await createListing(farmer, listingBody(ids, upazila));
  await makeLive(listing.id);

  chat = await startChat(buyer, { listing_id: listing.id });
  messages = [];
  for (const text of ['one', 'two', 'three']) {
    messages.push((await sendText(text === 'two' ? farmer : buyer, chat.id, text)).body.payload);
  }
  otherChat = await startChat(otherBuyer, { listing_id: listing.id });
  const otherMessage = (await sendText(farmer, otherChat.id, 'elsewhere')).body.payload;

  reportId = await reportMessage(buyer, messages[1].id);
  otherReportId = await reportMessage(otherBuyer, otherMessage.id);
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

describe('FR-13f transcript access', () => {
  it('checks the body', async () => {
    const cases = [
      [{ report_id: reportId }, 'reason'],
      [{ report_id: reportId, reason: 'short' }, 'reason'],
      [{ reason: REASON }, ''],
      [{ reason: REASON, report_id: reportId, support_request_id: randomUUID() }, ''],
      [{ reason: REASON, report_id: 'nope' }, 'report_id'],
      [{ reason: REASON, report_id: reportId, limit: 501 }, 'limit'],
    ];
    for (const [body, field] of cases) {
      const res = await readTranscript(chat.id, body);
      assert.equal(res.status, 422, JSON.stringify(body));
      assert.ok(res.body.errors.some((error) => error.field === field), field);
    }
    assert.equal((await auditOf('conversation', chat.id)).length, 0);
  });

  it('refuses a case that does not concern this chat or is closed', async () => {
    const closed = await reportMessage(buyer, messages[1].id);
    await query(`UPDATE reports SET status = 'dismissed', outcome = 'test_done' WHERE id = $1`, [closed]);
    for (const body of [
      { report_id: otherReportId },
      { report_id: closed },
      { report_id: randomUUID() },
      { complaint_id: randomUUID() },
      { support_request_id: randomUUID() },
    ]) {
      const res = await readTranscript(chat.id, { reason: REASON, ...body });
      assert.equal(res.status, 422, JSON.stringify(body));
      assert.equal(res.body.errors[0].field, Object.keys(body)[0]);
    }
    assert.equal((await auditOf('conversation', chat.id)).length, 0);
  });

  it('answers 404 for a conversation that does not exist', async () => {
    const res = await readTranscript(randomUUID(), { reason: REASON, report_id: reportId });
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'CONVERSATION_NOT_FOUND');
  });

  it('returns the chat through a linked report and audits each page', async () => {
    const first = await readTranscript(chat.id, { reason: REASON, report_id: reportId, limit: 2 });
    assert.equal(first.status, 200);
    assert.equal(first.headers['cache-control'], 'no-store');
    assert.deepEqual(first.body.payload.items.map((m) => m.body), ['one', 'two']);
    assert.equal(first.body.payload.conversation.buyer.id, buyer.id);
    assert.equal(JSON.stringify(first.body.payload).includes('@example.test'), false);

    const second = await readTranscript(chat.id, {
      reason: REASON,
      report_id: reportId,
      cursor: first.body.payload.next_cursor,
    });
    assert.deepEqual(second.body.payload.items.map((m) => m.body), ['three']);
    assert.equal(second.body.payload.next_cursor, null);

    const audit = await auditOf('conversation', chat.id);
    assert.equal(audit.length, 2);
    assert.ok(audit.every((entry) => entry.action === 'chat.read' && entry.actor_id === admin.id));
    assert.equal(audit[0].reason, REASON);
    assert.deepEqual(audit[0].new_values, {
      report_id: reportId,
      first_message_id: messages[0].id,
      last_message_id: messages[1].id,
      message_count: 2,
    });
    // The audit names messages; it never copies what they say.
    assert.equal(JSON.stringify(audit).includes('one'), false);
  });

  it('returns the chat through an open support request', async () => {
    const [support] = await query(
      `INSERT INTO support_requests (requester_id, conversation_id, subject)
       VALUES ($1, $2, 'test_support') RETURNING id`,
      [buyer.id, chat.id],
    );
    const res = await readTranscript(chat.id, { reason: REASON, support_request_id: support.id });
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.items.length, 3);

    await query(`UPDATE support_requests SET status = 'closed' WHERE id = $1`, [support.id]);
    const closed = await readTranscript(chat.id, { reason: REASON, support_request_id: support.id });
    assert.equal(closed.status, 422);
  });
});
