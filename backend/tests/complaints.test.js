// Step 19. FR-30c, FR-30e, FR-30f, FR-30h, FR-31d, FR-31e, FR-35c, FR-36h, FR-37a, FR-40d, FR-40g,
// decision 19: complaints, evidence, responses and their resolution. Refunds go through the fake
// gateway (API_PLAN decision 3).
//
// Orders, complaints, attachments, refunds, settlements and audit entries stay on the database;
// accounts are retired.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { auditOf, fieldsIn } from './helpers/admin.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { setUpOrderParties } from './helpers/orders.js';
import { money } from './helpers/delivery.js';
import { setListingStock } from './helpers/payments.js';
import { noticesFor, refundAction, refundsOf } from './helpers/refunds.js';
import { createPartner } from './helpers/shipments.js';
import { imageStore, png } from './helpers/uploads.js';
import {
  acceptDelivery,
  acceptanceState,
  complain,
  complaintBody,
  complaintsOf,
  deliveredOrder,
  endInspection,
  expectedStatement,
  raised,
  resolve,
  respond,
  settlementsOf,
} from './helpers/complaints.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { resetFakeGateway } from '../src/services/fakePaymentGateway.js';

const cleanup = createCleanup();
const keep = createCleanup();

let world;
let listing;
let operator;
let refundsAdmin;
let otherAdmin;
let partner;

const delivered = () => deliveredOrder(world, listing, operator, partner);
const detail = (user, id) => as(user, 'get', `/complaints/${id}`);
const evidence = (user, id, attachmentId) =>
  as(user, 'get', `/complaints/${id}/evidence/${attachmentId}`);
const currentOf = async (orderId) =>
  (await settlementsOf(orderId)).find((row) => row.is_current);

const payBack = async (refundId) => {
  for (const action of ['approve', 'process']) {
    const res = await refundAction(refundsAdmin, refundId, action);
    assert.equal(res.status, 200, JSON.stringify(res.body));
  }
};

const complaintCase = async () => {
  const order = await delivered();
  return { order, complaint: await raised(world, order.id) };
};

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  listing = await world.liveListing({ available_quantity: '1000' });
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  refundsAdmin = await createAdmin(['refunds']);
  otherAdmin = await createAdmin(['reconciliation']);
  partner = await createPartner(operator);
});

beforeEach(async () => {
  await resetRateLimits();
  resetFakeGateway();
  imageStore.reset();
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

describe('FR-30c raising a complaint', () => {
  it('validates the body', async () => {
    const order = await delivered();
    const empty = await complain(world.buyer, order.id, {});
    assert.equal(empty.status, 422);
    assert.deepEqual(fieldsIn(empty), ['affected_quantity', 'description', 'type']);
    for (const affected of ['0', '-1', '1.2345', 2]) {
      const res = await complain(world.buyer, order.id, complaintBody({ affected_quantity: affected }));
      assert.deepEqual(fieldsIn(res), ['affected_quantity'], `quantity ${affected}`);
    }
    const tooMuch = await complain(world.buyer, order.id, complaintBody({ affected_quantity: '21' }));
    assert.equal(tooMuch.body.code, 'AFFECTED_QUANTITY_TOO_LARGE');
    const badFile = await complain(world.buyer, order.id, complaintBody(), Buffer.from('not a photo'));
    assert.equal(badFile.status, 422);
    assert.equal(imageStore.uploads.length, 0);
    assert.deepEqual(await complaintsOf(order.id), []);
  });

  it('after the window is refused and uploads nothing', async () => {
    const order = await delivered();
    await endInspection(order.id);
    const res = await complain(world.buyer, order.id, complaintBody(), png());
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'INSPECTION_PERIOD_ENDED');
    assert.equal(imageStore.uploads.length, 0);
    assert.deepEqual(await complaintsOf(order.id), []);
    assert.equal((await acceptanceState(order.id)).acceptance_status, 'pending');
  });

  it('is the buyer’s alone; anyone else gets 404', async () => {
    const order = await delivered();
    for (const user of [world.otherBuyer, world.farmer, refundsAdmin]) {
      assert.equal((await complain(user, order.id)).status, 404);
    }
    assert.deepEqual(await complaintsOf(order.id), []);
  });

  it('keeps the evidence private, tells the farmer and staff, and is raised once', async () => {
    const order = await delivered();
    const text = 'test_complaint call 01712345678';
    const res = await complain(world.buyer, order.id, complaintBody({ description: text }), png());
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const { payload } = res.body;
    // FR-14f: complaint fields are not masked.
    assert.equal(payload.description, text);
    assert.equal(payload.status, 'open');
    assert.equal(payload.evidence.length, 1);
    assert.equal(imageStore.uploads[0].isPublic, false);
    assert.equal((await acceptanceState(order.id)).acceptance_status, 'complained');
    for (const user of [world.farmer, refundsAdmin]) {
      assert.equal(
        (await noticesFor(user.id, 'complaint.created', 'complaint', payload.id)).length,
        1,
      );
    }

    const second = await complain(world.buyer, order.id, complaintBody(), png());
    assert.equal(second.body.code, 'COMPLAINT_ALREADY_RAISED');
    assert.equal((await acceptDelivery(world.buyer, order.id)).body.code, 'COMPLAINT_ALREADY_RAISED');
    assert.equal(imageStore.uploads.length, 1);
  });
});

describe('FR-30e, FR-30f, FR-40g reading and answering', () => {
  it('another user gets 404 everywhere and sees nothing in their list', async () => {
    const order = await delivered();
    const made = await complain(world.buyer, order.id, complaintBody(), png());
    const { id, evidence: files } = made.body.payload;
    const attachmentId = files[0].attachment_id;

    for (const user of [world.otherBuyer, world.otherFarmer, otherAdmin, operator]) {
      assert.equal((await detail(user, id)).status, 404);
      assert.equal((await evidence(user, id, attachmentId)).status, 404);
      assert.equal((await respond(user, id, undefined, png())).status, 404);
      const list = await as(user, 'get', '/complaints');
      assert.equal(list.body.payload.items.some((item) => item.id === id), false);
    }
    assert.equal(imageStore.uploads.length, 1);
    assert.equal(imageStore.signed.length, 0);
    // A file of another complaint is not reachable through this one.
    assert.equal((await evidence(world.buyer, id, randomUUID())).status, 404);

    for (const user of [world.buyer, world.farmer, refundsAdmin]) {
      assert.equal((await detail(user, id)).status, 200);
      const link = await evidence(user, id, attachmentId);
      assert.equal(link.status, 200);
      assert.match(link.body.payload.url, /^https:\/\/signed\.test\//);
    }
    const mine = await as(world.farmer, 'get', '/complaints?status=open&limit=100');
    assert.equal(mine.body.payload.items.find((item) => item.id === id).my_role, 'farmer');
    assert.equal((await detail(world.farmer, id)).body.payload.buyer_id, undefined);
  });

  it('lets a withdrawn farmer answer', async () => {
    const { complaint } = await complaintCase();
    const [before] = await query('SELECT role FROM users WHERE id = $1', [world.farmer.id]);
    await query(`UPDATE users SET role = 'general_user' WHERE id = $1`, [world.farmer.id]);
    try {
      assert.equal((await detail(world.farmer, complaint.id)).status, 200);
      const res = await respond(world.farmer, complaint.id, { body: 'test_reply' }, png());
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.equal(res.body.payload.author_role, 'farmer');
    } finally {
      await query('UPDATE users SET role = $2 WHERE id = $1', [world.farmer.id, before.role]);
    }
    const after = (await detail(world.buyer, complaint.id)).body.payload;
    assert.equal(after.status, 'farmer_responded');
    assert.equal(after.responses.length, 1);
    assert.equal(after.evidence[0].response_id, after.responses[0].id);
    assert.equal(
      (await noticesFor(world.buyer.id, 'complaint.response_added', 'complaint', complaint.id)).length,
      1,
    );
  });

  it('records who answered and validates the text', async () => {
    const { complaint } = await complaintCase();
    assert.deepEqual(fieldsIn(await respond(world.buyer, complaint.id, {})), ['body']);
    const buyer = await respond(world.buyer, complaint.id);
    assert.equal(buyer.body.payload.author_role, 'buyer');
    const admin = await respond(refundsAdmin, complaint.id);
    assert.equal(admin.body.payload.author_role, 'admin');
    // Only the farmer's reply moves the status.
    assert.equal((await detail(world.buyer, complaint.id)).body.payload.status, 'open');
  });
});

describe('FR-30f, FR-35c the admin queue and resolution', () => {
  it('needs an admin holding refunds', async () => {
    const { complaint } = await complaintCase();
    for (const user of [world.buyer, world.farmer, otherAdmin, operator]) {
      assert.equal((await as(user, 'get', '/admin/complaints')).status, 403);
      assert.equal((await resolve(user, complaint.id, { outcome: 'rejected' })).status, 403);
    }
    const queue = await as(refundsAdmin, 'get', `/admin/complaints?order_id=${complaint.order_id}`);
    assert.equal(queue.status, 200);
    assert.deepEqual(queue.body.payload.items.map((item) => item.id), [complaint.id]);
  });

  it('validates the outcome and its amount', async () => {
    const { order, complaint } = await complaintCase();
    assert.deepEqual(fieldsIn(await resolve(refundsAdmin, complaint.id, {})), ['outcome']);
    const cases = [
      [{ outcome: 'partial_refund' }, 'AMOUNT_REQUIRED'],
      [{ outcome: 'adjustment' }, 'AMOUNT_REQUIRED'],
      [{ outcome: 'rejected', amount: '1.00' }, 'AMOUNT_NOT_ALLOWED'],
      [{ outcome: 'full_refund', affects_product_value: false }, 'AFFECTS_PRODUCT_VALUE_NOT_ALLOWED'],
      [{ outcome: 'adjustment', amount: '999999.00' }, 'AMOUNT_ABOVE_FARMER_SHARE'],
      [{ outcome: 'partial_refund', amount: '999999.00' }, 'AMOUNT_ABOVE_FARMER_SHARE'],
    ];
    for (const [body, code] of cases) {
      assert.equal((await resolve(refundsAdmin, complaint.id, body)).body.code, code);
    }
    assert.equal((await resolve(refundsAdmin, randomUUID(), { outcome: 'rejected' })).status, 404);
    assert.equal((await complaintsOf(order.id))[0].status, 'open');
    assert.deepEqual(await settlementsOf(order.id), []);
  });

  it('an adjustment lowers what the farmer is owed, once, with an audit entry', async () => {
    const { order, complaint } = await complaintCase();
    const results = await Promise.all([
      resolve(refundsAdmin, complaint.id, { outcome: 'adjustment', amount: '40.00' }),
      resolve(refundsAdmin, complaint.id, { outcome: 'adjustment', amount: '40.00' }),
    ]);
    assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
    const expected = await expectedStatement(order.id);
    assert.partialDeepStrictEqual(await settlementsOf(order.id), [
      {
        adjustments_deducted: '40.00',
        net_payable: await money('$1::numeric - 40', [expected.net]),
        eligibility: 'eligible',
      },
    ]);
    assert.deepEqual(await refundsOf(order.id), []);
    assert.equal((await acceptanceState(order.id)).order_status, 'completed');
    const audit = await auditOf('complaint', complaint.id);
    assert.deepEqual(audit.map((entry) => entry.action), ['complaint.resolve']);
    assert.equal((await respond(world.farmer, complaint.id)).body.code, 'COMPLAINT_ALREADY_RESOLVED');
  });

  it('a partial refund holds the statement until the fake gateway pays it back', async () => {
    const { order, complaint } = await complaintCase();
    const res = await resolve(refundsAdmin, complaint.id, {
      outcome: 'partial_refund',
      amount: '100.00',
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const [refund] = await refundsOf(order.id);
    assert.partialDeepStrictEqual(refund, {
      status: 'requested',
      amount: '100.00',
      category: 'complaint',
      affects_product_value: true,
    });
    assert.equal((await complaintsOf(order.id))[0].refund_id, refund.id);
    assert.partialDeepStrictEqual(await currentOf(order.id), {
      eligibility: 'held',
      hold_reason: 'refund_pending',
      refunds_deducted: '0.00',
    });

    await payBack(refund.id);
    const expected = await expectedStatement(order.id);
    assert.partialDeepStrictEqual(await currentOf(order.id), {
      version: 2,
      refunds_deducted: '100.00',
      net_payable: await money('$1::numeric - 100', [expected.net]),
      eligibility: 'eligible',
      hold_reason: null,
    });
  });

  it('a full refund gives the buyer everything and leaves the farmer owed nothing', async () => {
    const { order, complaint } = await complaintCase();
    const res = await resolve(refundsAdmin, complaint.id, { outcome: 'full_refund' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const refunds = await refundsOf(order.id);
    const [{ paid }] = await query(
      `SELECT sum(amount)::numeric(14,2)::text AS paid FROM payments
        WHERE order_id = $1 AND status = 'succeeded'`,
      [order.id],
    );
    const [{ total }] = await query(
      'SELECT sum(amount)::numeric(14,2)::text AS total FROM refunds WHERE order_id = $1',
      [order.id],
    );
    assert.equal(total, paid);
    // FR-31e: only the farmer's share counts against the farmer, not delivery or commission.
    const expected = await expectedStatement(order.id);
    assert.equal(refunds.find((row) => row.affects_product_value).amount, expected.net);

    for (const refund of refunds) {
      await payBack(refund.id);
    }
    assert.partialDeepStrictEqual(await currentOf(order.id), {
      net_payable: '0.00',
      eligibility: 'eligible',
    });
  });
});
