// Step 23. FR-37a, FR-37c, FR-37d, FR-36h, FR-40c, FR-40d, FR-40g: support requests, their
// messages and attachments, and the staff queue.
//
// Orders and audit entries stay on the database; the support rows, chats and notices written here
// are removed, and accounts are retired.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { auditOf, fieldsIn } from './helpers/admin.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { startChat } from './helpers/chat.js';
import { orderBody, placeOrder, setUpOrderParties } from './helpers/orders.js';
import { noticesFor } from './helpers/refunds.js';
import { imageStore, png } from './helpers/uploads.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { SIGNED_URL_TTL_SECONDS } from '../src/services/uploadService.js';

const cleanup = createCleanup();
const keep = createCleanup();

let world;
let order;
let conversation;
let otherConversation;
let reportsAdmin;
let secondReportsAdmin;
let otherAdmin;
let logisticsWithReports;
let outsider;
let suspended;
const authors = [];

const body = (overrides = {}) => ({
  subject: 'test_support payment question',
  body: 'test_support I need help with this',
  ...overrides,
});

const create = (user, fields = body()) => as(user, 'post', '/support-requests').send(fields);

const createWithFile = (user, fields = body(), file = png(), name = 'evidence.png') =>
  as(user, 'post', '/support-requests').field(fields).attach('attachments', file, name);

const made = async (user = world.buyer, fields) => {
  const res = await create(user, fields);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.payload;
};

const madeWithFile = async (user = world.buyer) => {
  const res = await createWithFile(user);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.payload;
};

const detail = (user, id) => as(user, 'get', `/support-requests/${id}`);
const attachment = (user, id, attachmentId) =>
  as(user, 'get', `/support-requests/${id}/attachments/${attachmentId}`);
const reply = (user, id, fields = { body: 'test_support more detail' }) =>
  as(user, 'post', `/support-requests/${id}/messages`).send(fields);
const manage = (user, id, fields) => as(user, 'patch', `/admin/support-requests/${id}`).send(fields);
const notices = (userId, type, id) => noticesFor(userId, type, 'support_request', id);

const requestCount = async (userId) => {
  const [row] = await query(
    'SELECT count(*)::int AS total FROM support_requests WHERE requester_id = $1',
    [userId],
  );
  return row.total;
};

const removeSupportRows = async () => {
  const mine = 'SELECT id FROM support_requests WHERE requester_id = ANY($1::uuid[])';
  const files = await query(
    `SELECT ma.attachment_id AS id
       FROM support_message_attachments ma
       JOIN support_messages m ON m.id = ma.support_message_id
      WHERE m.support_request_id IN (${mine})`,
    [authors],
  );
  await query(`DELETE FROM support_messages WHERE support_request_id IN (${mine})`, [authors]);
  await query('DELETE FROM support_requests WHERE requester_id = ANY($1::uuid[])', [authors]);
  await query('DELETE FROM attachments WHERE id = ANY($1::uuid[])', [files.map((row) => row.id)]);
  await query(
    `DELETE FROM messages WHERE conversation_id IN
       (SELECT id FROM conversations WHERE buyer_id = ANY($1::uuid[]))`,
    [authors],
  );
  await query('DELETE FROM conversations WHERE buyer_id = ANY($1::uuid[])', [authors]);
  await query('DELETE FROM notifications WHERE user_id = ANY($1::uuid[])', [authors]);
};

before(async () => {
  await retireTestAccounts();
  await resetRateLimits();
  world = await setUpOrderParties({ cleanup, keep });
  const listing = await world.liveListing({ available_quantity: '1000' });
  order = await placeOrder(world.buyer, orderBody(listing.id, world.buyerAddressId));
  conversation = await startChat(world.buyer, { listing_id: listing.id });
  otherConversation = await startChat(world.otherBuyer, { listing_id: listing.id });
  reportsAdmin = await createAdmin(['reports']);
  secondReportsAdmin = await createAdmin(['reports']);
  otherAdmin = await createAdmin(['refunds']);
  logisticsWithReports = await createAccount({
    role: 'logistics_operator',
    permissions: ['reports'],
  });
  outsider = await createAccount();
  suspended = await createAccount({ status: 'suspended' });
  authors.push(
    ...[world.buyer, world.otherBuyer, world.farmer, world.otherFarmer, outsider, suspended,
      logisticsWithReports, reportsAdmin, secondReportsAdmin].map((user) => user.id),
  );
});

beforeEach(async () => {
  await resetRateLimits();
  imageStore.reset();
});

after(async () => {
  try {
    await removeSupportRows();
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-37c: sending a support request', () => {
  it('needs a login', async () => {
    assert.equal((await api().post('/api/v1/support-requests').send(body())).status, 401);
    assert.equal((await api().get('/api/v1/support-requests')).status, 401);
  });

  it('validates the fields', async () => {
    const cases = [
      [{ subject: undefined }, 'subject'],
      [{ subject: 'x'.repeat(151) }, 'subject'],
      [{ body: '   ' }, 'body'],
      [{ body: 'x'.repeat(2001) }, 'body'],
      [{ order_id: 'nope' }, 'order_id'],
      [{ conversation_id: ['a'] }, 'conversation_id'],
    ];
    for (const [overrides, field] of cases) {
      const res = await create(world.buyer, body(overrides));
      assert.equal(res.status, 422, field);
      assert.deepEqual(fieldsIn(res), [field]);
    }
  });

  it('links the order of either party', async () => {
    for (const user of [world.buyer, world.farmer]) {
      const request = await made(user, body({ order_id: order.id }));
      assert.equal(request.order_id, order.id);
      assert.equal(request.order_number, order.order_number);
      assert.equal(request.status, 'open');
    }
    const request = await made(world.buyer, body({ conversation_id: conversation.id }));
    assert.equal(request.conversation_id, conversation.id);
  });

  it('refuses an order or chat that is not the caller’s, and uploads and stores nothing', async () => {
    const before = await requestCount(world.otherBuyer.id);
    const cases = [
      [{ order_id: order.id }, 'ORDER_NOT_FOUND'],
      [{ order_id: randomUUID() }, 'ORDER_NOT_FOUND'],
      [{ conversation_id: conversation.id }, 'CONVERSATION_NOT_FOUND'],
      [{ conversation_id: randomUUID() }, 'CONVERSATION_NOT_FOUND'],
      // A chat of their own does not carry somebody else's order with it.
      [{ conversation_id: otherConversation.id, order_id: order.id }, 'ORDER_NOT_FOUND'],
    ];
    for (const [link, code] of cases) {
      const res = await createWithFile(world.otherBuyer, body(link));
      assert.equal(res.status, 404, JSON.stringify(res.body));
      assert.equal(res.body.code, code);
    }
    assert.equal(imageStore.uploads.length, 0);
    assert.equal(await requestCount(world.otherBuyer.id), before);
  });

  it('is open to a suspended account', async () => {
    await made(suspended);
  });

  it('sets is_staff itself', async () => {
    const request = await made(world.buyer, body({ is_staff: true }));
    assert.equal(request.messages.length, 1);
    assert.equal(request.messages[0].is_staff, false);
    const multipart = await createWithFile(world.buyer, { ...body(), is_staff: 'true' });
    assert.equal(multipart.body.payload.messages[0].is_staff, false);
  });

  it('keeps attachments private and refuses other files', async () => {
    const request = await madeWithFile();
    const [file] = request.messages[0].attachments;
    assert.equal(file.mime_type, 'image/png');
    assert.equal(imageStore.uploads[0].isPublic, false);
    const [row] = await query('SELECT bucket FROM attachments WHERE id = $1', [file.id]);
    assert.equal(row.bucket, 'private');

    imageStore.reset();
    const refused = await createWithFile(world.buyer, body(), Buffer.from('not an image'));
    assert.equal(refused.status, 422);
    assert.deepEqual(fieldsIn(refused), ['attachments']);
    assert.equal(imageStore.uploads.length, 0);
  });

  it('is rate limited (FR-40c)', async () => {
    for (let sent = 0; sent < 10; sent += 1) {
      await made(outsider);
    }
    assert.equal((await create(outsider)).status, 429);
  });
});

describe('FR-37d, FR-40g: reading support requests', () => {
  it('lists only the caller’s own', async () => {
    const mine = await made(world.otherFarmer);
    const theirs = await made(world.buyer);
    const res = await as(world.otherFarmer, 'get', '/support-requests?limit=100');
    assert.equal(res.status, 200);
    const found = res.body.payload.items.map((item) => item.id);
    assert.ok(found.includes(mine.id));
    assert.ok(!found.includes(theirs.id));
    assert.equal(res.body.payload.pagination.total, found.length);
    const closed = await as(world.otherFarmer, 'get', '/support-requests?status=closed');
    assert.equal(closed.body.payload.items.length, 0);
    assert.equal((await as(world.buyer, 'get', '/support-requests?status=x')).status, 422);
  });

  it('gives anyone else 404 on every route of a request and its attachments', async () => {
    const request = await madeWithFile();
    const [file] = request.messages[0].attachments;
    imageStore.reset();
    const others = [world.otherBuyer, world.farmer, outsider, otherAdmin, logisticsWithReports];
    for (const user of others) {
      const answers = [
        await detail(user, request.id),
        await attachment(user, request.id, file.id),
        await reply(user, request.id),
      ];
      for (const res of answers) {
        assert.equal(res.status, 404, JSON.stringify(res.body));
      }
    }
    // Their own request does not open another request's file.
    const own = await made(world.otherBuyer);
    assert.equal((await attachment(world.otherBuyer, own.id, file.id)).status, 404);
    assert.equal((await attachment(reportsAdmin, own.id, file.id)).status, 404);
    assert.equal(imageStore.signed.length, 0);
    const [row] = await query(
      'SELECT count(*)::int AS total FROM support_messages WHERE support_request_id = $1',
      [request.id],
    );
    assert.equal(row.total, 1);
  });

  it('serves an attachment by a short-lived signed link to the owner and reports staff', async () => {
    const request = await madeWithFile();
    const [file] = request.messages[0].attachments;
    for (const user of [world.buyer, reportsAdmin]) {
      imageStore.reset();
      const started = Date.now();
      const res = await attachment(user, request.id, file.id);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.headers['cache-control'], 'no-store');
      assert.equal(imageStore.signed.length, 1);
      assert.match(res.body.payload.url, /^https:\/\/signed\.test\//);
      const lifetime = Date.parse(res.body.payload.expires_at) - started;
      assert.ok(lifetime > 0 && lifetime <= SIGNED_URL_TTL_SECONDS * 1000 + 1000);
      assert.ok(SIGNED_URL_TTL_SECONDS <= 15 * 60);
    }
  });

  it('shows staff the requester and hides staff names from the requester', async () => {
    const request = await made(world.buyer);
    await reply(reportsAdmin, request.id);
    const staff = (await detail(reportsAdmin, request.id)).body.payload;
    assert.equal(staff.requester.id, world.buyer.id);
    assert.equal(staff.requester.mobile_number, undefined);
    assert.equal(staff.messages[1].author_id, reportsAdmin.id);
    const own = (await detail(world.buyer, request.id)).body.payload;
    assert.equal(own.requester, undefined);
    assert.equal(own.assigned_to, undefined);
    assert.equal(own.messages[1].is_staff, true);
    assert.equal(own.messages[1].author_id, undefined);
    assert.equal(own.messages[1].author_name, undefined);
  });
});

describe('FR-37d, FR-37a: replies', () => {
  it('marks a reply as staff or not from who sends it', async () => {
    const request = await made(world.buyer);
    const answered = await reply(reportsAdmin, request.id, {
      body: 'test_support we are looking',
      is_staff: false,
    });
    assert.equal(answered.status, 201, JSON.stringify(answered.body));
    assert.equal(answered.body.payload.messages[1].is_staff, true);
    assert.equal(answered.body.payload.status, 'waiting_on_user');
    assert.equal((await notices(world.buyer.id, 'support.reply_added', request.id)).length, 1);

    const back = await reply(world.buyer, request.id, { body: 'test_support thanks', is_staff: true });
    assert.equal(back.body.payload.messages[2].is_staff, false);
    assert.equal(back.body.payload.status, 'open');
    // Nobody has the request, so everyone who can answer is told.
    for (const admin of [reportsAdmin, secondReportsAdmin]) {
      assert.equal((await notices(admin.id, 'support.reply_added', request.id)).length, 1);
    }
  });

  it('treats an administrator writing on their own request as the requester', async () => {
    const request = await made(reportsAdmin);
    const res = await reply(reportsAdmin, request.id);
    assert.equal(res.body.payload.messages[1].is_staff, false);
  });

  it('validates a reply and takes a file with it', async () => {
    const request = await made(world.buyer);
    assert.equal((await reply(world.buyer, request.id, {})).status, 422);
    assert.equal((await reply(world.buyer, 'nope')).status, 422);
    const res = await as(world.buyer, 'post', `/support-requests/${request.id}/messages`)
      .field('body', 'test_support photo')
      .attach('attachments', png(), 'photo.png');
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.payload.messages[1].attachments.length, 1);
  });
});

describe('FR-37d, FR-36h: the staff queue', () => {
  it('is only for administrators holding reports', async () => {
    const request = await made(world.buyer);
    for (const user of [world.buyer, otherAdmin, logisticsWithReports]) {
      assert.equal((await as(user, 'get', '/admin/support-requests')).status, 403);
      assert.equal((await manage(user, request.id, { status: 'closed' })).status, 403);
    }
  });

  it('validates a change and the assignee', async () => {
    const request = await made(world.buyer);
    assert.equal((await manage(reportsAdmin, request.id, {})).status, 422);
    assert.equal((await manage(reportsAdmin, request.id, { status: 'done' })).status, 422);
    assert.equal((await manage(reportsAdmin, request.id, { assigned_to: 7 })).status, 422);
    for (const user of [world.buyer, otherAdmin, logisticsWithReports]) {
      const res = await manage(reportsAdmin, request.id, { assigned_to: user.id });
      assert.equal(res.status, 422);
      assert.deepEqual(fieldsIn(res), ['assigned_to']);
    }
    assert.equal((await manage(reportsAdmin, randomUUID(), { status: 'closed' })).status, 404);
  });

  it('assigns and moves a request, with an audit entry and notices', async () => {
    const request = await made(world.buyer);
    const res = await manage(reportsAdmin, request.id, {
      status: 'in_progress',
      assigned_to: secondReportsAdmin.id,
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.payload.status, 'in_progress');
    assert.equal(res.body.payload.assigned_to, secondReportsAdmin.id);

    const [entry] = await auditOf('support_request', request.id);
    assert.equal(entry.action, 'support_request.update');
    assert.equal(entry.actor_id, reportsAdmin.id);
    assert.deepEqual(entry.old_values, { status: 'open', assigned_to: null });
    assert.deepEqual(entry.new_values, {
      status: 'in_progress',
      assigned_to: secondReportsAdmin.id,
    });
    assert.equal((await notices(world.buyer.id, 'support.status_changed', request.id)).length, 1);
    assert.equal(
      (await notices(secondReportsAdmin.id, 'support.assigned', request.id)).length,
      1,
    );

    const queue = await as(
      reportsAdmin,
      'get',
      `/admin/support-requests?assigned_to=${secondReportsAdmin.id}&status=in_progress`,
    );
    assert.deepEqual(queue.body.payload.items.map((item) => item.id), [request.id]);

    // Only the assignee hears of the requester's next message.
    await reply(world.buyer, request.id);
    assert.equal(
      (await notices(secondReportsAdmin.id, 'support.reply_added', request.id)).length,
      1,
    );
    assert.equal((await notices(reportsAdmin.id, 'support.reply_added', request.id)).length, 0);

    const cleared = await manage(reportsAdmin, request.id, { assigned_to: null });
    assert.equal(cleared.body.payload.assigned_to, null);
    await manage(reportsAdmin, request.id, { assigned_to: null });
    assert.equal((await auditOf('support_request', request.id)).length, 2);
  });

  it('keeps a closed request closed', async () => {
    const request = await made(world.buyer);
    assert.equal((await manage(reportsAdmin, request.id, { status: 'closed' })).status, 200);
    for (const res of [
      await reply(world.buyer, request.id),
      await reply(reportsAdmin, request.id),
      await manage(reportsAdmin, request.id, { status: 'open' }),
    ]) {
      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'SUPPORT_REQUEST_CLOSED');
    }
  });
});
