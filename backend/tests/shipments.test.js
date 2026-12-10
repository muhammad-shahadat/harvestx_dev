// Step 18, part A. FR-14, FR-22c to FR-22f, FR-26d, FR-29a to FR-29e, FR-30a, FR-30g, FR-40c,
// FR-40d, FR-40g: shipment status, failed attempts, proof of receipt and the parties' timeline.
//
// Orders, shipments, proofs, attempts and the rows they reference stay on the database; accounts
// are retired. Uploads and payments go to stubs (uploads.js, setupEnv.js).
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { fieldsIn } from './helpers/admin.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { notificationsOf, setUpOrderParties } from './helpers/orders.js';
import { deliveryHistoryOf } from './helpers/delivery.js';
import { readyOrder, setListingStock } from './helpers/payments.js';
import { noticesFor, paidOrder } from './helpers/refunds.js';
import { imageStore, png } from './helpers/uploads.js';
import {
  approveCancel,
  askToCancel,
  attemptsOf,
  collectedOrder,
  createPartner,
  deliveryState,
  dispatchedOrder,
  failedAttempt,
  orderShipment,
  plannedRun,
  proofsOf,
  receiptCode,
  receiptProof,
  shipmentEventsOf,
  shipmentOf,
  tomorrow,
  updateStatus,
} from './helpers/shipments.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { resetFakeGateway } from '../src/services/fakePaymentGateway.js';

const cleanup = createCleanup();
const keep = createCleanup();

let world;
let listing;
let operator;
let refundsAdmin;
let partner;

const collected = () => collectedOrder(world, listing, operator, partner);
const dispatched = () => dispatchedOrder(world, listing, operator, partner);
const detail = (user, shipmentId) => as(user, 'get', `/logistics/shipments/${shipmentId}`);
const confirmed = (shipmentId) =>
  receiptProof(operator, shipmentId, { method: 'recipient_confirmation' });
const attemptBody = (overrides = {}) => ({
  kind: 'delivery',
  reason: 'test_reason shop closed',
  rescheduled_to: tomorrow(),
  ...overrides,
});

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  listing = await world.liveListing({ available_quantity: '1000' });
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  refundsAdmin = await createAdmin(['refunds']);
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

describe('FR-29a, FR-29b status updates', () => {
  it('are for logistics staff and validate the body', async () => {
    const id = randomUUID();
    for (const user of [world.buyer, world.farmer, refundsAdmin]) {
      assert.equal((await as(user, 'get', '/logistics/shipments')).status, 403);
      assert.equal((await detail(user, id)).status, 403);
      assert.equal((await updateStatus(user, id, { status: 'in_transit' })).status, 403);
      assert.equal((await failedAttempt(user, id, attemptBody())).status, 403);
      assert.equal((await receiptProof(user, id, { method: 'photo' }, png())).status, 403);
    }
    assert.equal(imageStore.uploads.length, 0);

    assert.deepEqual(fieldsIn(await updateStatus(operator, id, {})), ['status']);
    // Collecting is recorded with the quantities, not as a bare status.
    for (const status of ['scheduled', 'picked_up', 'lost']) {
      assert.deepEqual(fieldsIn(await updateStatus(operator, id, { status })), ['status']);
    }
    for (const status of ['delivery_attempted', 'delivery_exception']) {
      for (const reason of [undefined, null, '  ']) {
        const res = await updateStatus(operator, id, { status, reason });
        assert.equal(res.status, 422);
        assert.deepEqual(fieldsIn(res), ['reason']);
      }
    }
    assert.equal((await updateStatus(operator, id, { status: 'in_transit' })).status, 404);
    assert.equal((await detail(operator, id)).status, 404);
    assert.equal((await failedAttempt(operator, id, attemptBody())).status, 404);
    assert.equal((await confirmed(id)).status, 404);
  });

  it('need a dispatched run and collected goods', async () => {
    const { order } = await paidOrder(world, listing, operator);
    await plannedRun(world, operator, partner, [order.id]);
    const { id } = await shipmentOf(order.id);
    const planned = await updateStatus(operator, id, { status: 'in_transit' });
    assert.equal(planned.body.code, 'DELIVERY_RUN_NOT_DISPATCHED');
    assert.equal((await confirmed(id)).body.code, 'DELIVERY_RUN_NOT_DISPATCHED');

    const { shipmentId } = await dispatched();
    for (const status of ['in_transit', 'delivered']) {
      const res = await updateStatus(operator, shipmentId, { status });
      assert.equal(res.body.code, 'INVALID_SHIPMENT_STATUS');
    }
    assert.equal((await confirmed(shipmentId)).body.code, 'INVALID_SHIPMENT_STATUS');
  });

  it('are timed, name the operator and follow on the order', async () => {
    const { order, shipmentId } = await collected();
    const res = await updateStatus(operator, shipmentId, {
      status: 'in_transit',
      notes: 'test_left at noon',
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.payload.shipment.status, 'in_transit');
    assert.equal((await deliveryState(order.id)).delivery_status, 'in_transit');
    assert.deepEqual((await shipmentEventsOf(shipmentId)).at(-1), {
      status: 'in_transit',
      reason: null,
      notes: 'test_left at noon',
      recorded_by: operator.id,
    });
    assert.deepEqual((await deliveryHistoryOf(order.id)).at(-1), {
      from_value: 'picked_up',
      to_value: 'in_transit',
      actor_type: 'user',
      actor_id: operator.id,
    });

    const stuck = await updateStatus(operator, shipmentId, {
      status: 'delivery_exception',
      reason: 'test_reason road closed, call 01712345678',
    });
    assert.equal(stuck.status, 201);
    assert.equal(stuck.body.payload.reason_masked, true);
    const event = (await shipmentEventsOf(shipmentId)).at(-1);
    assert.ok(!event.reason.includes('01712345678'));
    assert.equal((await noticesFor(operator.id, 'shipment.exception', 'shipment', shipmentId)).length, 1);
    for (const user of [world.buyer, world.farmer]) {
      assert.equal((await notificationsOf(user.id, 'shipment.exception', order.id)).length, 1);
    }
    // Only an administrator takes it out of the exception (part B).
    const back = await updateStatus(operator, shipmentId, { status: 'in_transit' });
    assert.equal(back.body.code, 'INVALID_SHIPMENT_STATUS');
  });
});

describe('FR-29d, FR-29e no delivery without a proof', () => {
  it('refuses Delivered until a proof is recorded, then starts the inspection period', async () => {
    const { order, shipmentId } = await collected();
    const bare = await updateStatus(operator, shipmentId, { status: 'delivered' });
    assert.equal(bare.status, 409);
    assert.equal(bare.body.code, 'RECEIPT_PROOF_REQUIRED');
    assert.equal((await shipmentOf(order.id)).status, 'picked_up');
    assert.equal((await deliveryState(order.id)).delivered_at, null);

    assert.equal((await confirmed(shipmentId)).status, 201);
    const done = await updateStatus(operator, shipmentId, { status: 'delivered' });
    assert.equal(done.status, 201);
    assert.notEqual(done.body.payload.shipment.delivered_at, null);

    const state = await deliveryState(order.id);
    assert.equal(state.order_status, 'confirmed');
    assert.equal(state.delivery_status, 'delivered');
    // FR-30g: received is not yet accepted.
    assert.equal(state.acceptance_status, 'pending');
    assert.equal(state.buyer_accepted_at, null);
    assert.equal(state.inspection_seconds, state.expected_inspection_seconds);
    const [acceptance] = await query(
      `SELECT from_value, to_value FROM order_status_history
        WHERE order_id = $1 AND status_kind = 'acceptance'`,
      [order.id],
    );
    assert.deepEqual(acceptance, { from_value: 'not_applicable', to_value: 'pending' });
    const [notice] = await notificationsOf(world.buyer.id, 'shipment.delivered', order.id);
    assert.notEqual(notice.params.inspection_ends_at, null);

    for (const status of ['delivered', 'in_transit']) {
      const res = await updateStatus(operator, shipmentId, { status });
      assert.equal(res.body.code, 'INVALID_SHIPMENT_STATUS');
    }
    assert.equal((await confirmed(shipmentId)).body.code, 'INVALID_SHIPMENT_STATUS');
    assert.equal((await receiptCode(world.buyer, order.id)).body.code, 'ALREADY_DELIVERED');
  });

  it('delivers once when two updates arrive together', async () => {
    const { order, shipmentId } = await collected();
    await confirmed(shipmentId);
    const answers = await Promise.all([
      updateStatus(operator, shipmentId, { status: 'delivered' }),
      updateStatus(operator, shipmentId, { status: 'delivered' }),
    ]);
    assert.deepEqual(answers.map((res) => res.status).sort(), [201, 409]);
    const history = await deliveryHistoryOf(order.id);
    assert.equal(history.filter((row) => row.to_value === 'delivered').length, 1);
  });

  it('gives the code to the order’s buyer only, once per call', async () => {
    const { order, shipmentId } = await collected();
    for (const user of [world.farmer, world.otherBuyer, operator]) {
      assert.equal((await receiptCode(user, order.id)).status, 404);
    }
    const none = await receiptProof(operator, shipmentId, {
      method: 'confirmation_code',
      code: '000000',
    });
    assert.equal(none.body.code, 'INVALID_CONFIRMATION_CODE');

    const first = await receiptCode(world.buyer, order.id);
    assert.equal(first.status, 201);
    assert.equal(first.headers['cache-control'], 'no-store');
    assert.match(first.body.payload.code, /^\d{6}$/);
    const stored = (await shipmentOf(order.id)).confirmation_code_hash;
    assert.match(stored, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify((await detail(operator, shipmentId)).body).includes(stored));

    let second = await receiptCode(world.buyer, order.id);
    // One chance in a million that the new code is the old one.
    while (second.body.payload.code === first.body.payload.code) {
      second = await receiptCode(world.buyer, order.id);
    }
    const old = await receiptProof(operator, shipmentId, {
      method: 'confirmation_code',
      code: first.body.payload.code,
    });
    assert.equal(old.status, 422);
    assert.deepEqual(fieldsIn(old), ['code']);
    assert.equal((await proofsOf(shipmentId)).length, 0);

    const good = await receiptProof(operator, shipmentId, {
      method: 'confirmation_code',
      code: second.body.payload.code,
    });
    assert.equal(good.status, 201);
    assert.equal(good.body.payload.has_attachment, false);
    assert.equal((await updateStatus(operator, shipmentId, { status: 'delivered' })).status, 201);
  });

  it('has no code before the order is paid and on a run', async () => {
    const unpaid = await readyOrder(world, listing, operator);
    assert.equal((await receiptCode(world.buyer, unpaid.id)).body.code, 'ORDER_NOT_PAID');
    const { order } = await paidOrder(world, listing, operator);
    assert.equal((await receiptCode(world.buyer, order.id)).body.code, 'NO_SHIPMENT');
  });

  it('limits how often a code is asked for (FR-40c)', async () => {
    const id = randomUUID();
    for (let call = 0; call < 20; call += 1) {
      assert.equal((await receiptCode(world.buyer, id)).status, 404);
    }
    assert.equal((await receiptCode(world.buyer, id)).status, 429);
  });

  it('stores a signature or photo privately and checks the file', async () => {
    const { shipmentId } = await collected();
    const url = { method: 'signature' };
    assert.deepEqual(fieldsIn(await receiptProof(operator, shipmentId, url)), ['proof']);
    assert.deepEqual(fieldsIn(await receiptProof(operator, shipmentId, { method: 'hope' })), [
      'method',
    ]);
    assert.deepEqual(
      fieldsIn(await receiptProof(operator, shipmentId, { method: 'confirmation_code' })),
      ['code'],
    );
    const fake = await receiptProof(operator, shipmentId, url, Buffer.from('not an image at all'));
    assert.equal(fake.status, 422);
    assert.equal(imageStore.uploads.length, 0);

    const res = await receiptProof(operator, shipmentId, url, png());
    assert.equal(res.status, 201);
    assert.equal(res.body.payload.has_attachment, true);
    const [proof] = await proofsOf(shipmentId);
    assert.equal(proof.bucket, 'private');
    assert.equal(imageStore.uploads[0].isPublic, false);
    assert.deepEqual(imageStore.kept(), [proof.storage_key]);

    const seen = await detail(operator, shipmentId);
    assert.match(seen.body.payload.receipt_proofs[0].file.url, /^https:\/\/signed\.test\//);
    assert.equal(seen.body.payload.receipt_proofs[0].storage_key, undefined);
  });
});

describe('FR-22d to FR-22f failed attempts', () => {
  it('records a failed pickup without moving the shipment', async () => {
    const { order, shipmentId } = await dispatched();
    const wrongKind = await failedAttempt(operator, shipmentId, attemptBody());
    assert.equal(wrongKind.body.code, 'INVALID_SHIPMENT_STATUS');
    const noDate = await failedAttempt(operator, shipmentId, {
      kind: 'pickup',
      reason: 'test_reason farmer away',
    });
    assert.deepEqual(fieldsIn(noDate), ['rescheduled_to']);
    const past = await failedAttempt(
      operator,
      shipmentId,
      attemptBody({ kind: 'pickup', rescheduled_to: '2020-01-01T00:00:00Z' }),
    );
    assert.deepEqual(fieldsIn(past), ['rescheduled_to']);
    assert.deepEqual(fieldsIn(await failedAttempt(operator, shipmentId, {})), ['kind', 'reason']);

    const before = await deliveryState(order.id);
    const res = await failedAttempt(operator, shipmentId, attemptBody({ kind: 'pickup' }), png());
    assert.equal(res.status, 201);
    assert.equal(res.body.payload.attempt.has_evidence, true);
    const shipment = await shipmentOf(order.id);
    assert.equal(shipment.status, 'scheduled');
    assert.equal(shipment.failed_attempts, 0);
    assert.equal((await deliveryState(order.id)).delivery_status, before.delivery_status);
    const [attempt] = await attemptsOf(shipmentId);
    assert.equal(attempt.bucket, 'private');
    assert.equal(attempt.parties_notified, true);
    for (const user of [world.buyer, world.farmer]) {
      const [notice] = await notificationsOf(user.id, 'shipment.pickup_failed', order.id);
      assert.notEqual(notice.params.rescheduled_to, null);
    }
    const seen = await detail(operator, shipmentId);
    assert.match(seen.body.payload.delivery_attempts[0].file.url, /^https:\/\/signed\.test\//);
    assert.equal(seen.body.payload.pickup_record, null);
  });

  it('moves to Delivery Exception at the maximum, however the failure is reported', async () => {
    const { order, shipmentId } = await collected();
    const { max_attempts: max } = await deliveryState(order.id);
    for (let count = 1; count < max; count += 1) {
      const res = await updateStatus(operator, shipmentId, {
        status: 'delivery_attempted',
        reason: 'test_reason nobody there',
        rescheduled_to: tomorrow(),
      });
      assert.equal(res.status, 201);
      assert.equal(res.body.payload.shipment.status, 'delivery_attempted');
    }
    const last = await failedAttempt(operator, shipmentId, {
      kind: 'delivery',
      reason: 'test_reason refused, mail buyer@example.com',
    });
    assert.equal(last.status, 201);
    assert.equal(last.body.payload.reason_masked, true);
    assert.equal(last.body.payload.attempt.rescheduled_to, null);
    assert.equal(last.body.payload.shipment.status, 'delivery_exception');
    assert.equal(last.body.payload.shipment.failed_attempts, max);
    assert.equal((await deliveryState(order.id)).delivery_status, 'delivery_exception');
    const statuses = (await shipmentEventsOf(shipmentId)).map((event) => event.status);
    assert.deepEqual(statuses.slice(-2), ['delivery_attempted', 'delivery_exception']);
    assert.ok(!(await attemptsOf(shipmentId)).at(-1).reason.includes('example.com'));
    assert.equal((await noticesFor(operator.id, 'shipment.exception', 'shipment', shipmentId)).length, 1);

    const more = await failedAttempt(operator, shipmentId, attemptBody());
    assert.equal(more.body.code, 'INVALID_SHIPMENT_STATUS');

    const queue = await as(
      operator,
      'get',
      '/logistics/shipments?status=delivery_exception&limit=100',
    );
    assert.equal(queue.status, 200);
    assert.ok(queue.body.payload.items.every((item) => item.status === 'delivery_exception'));
    assert.ok(queue.body.payload.items.some((item) => item.id === shipmentId));
    assert.equal((await as(operator, 'get', '/logistics/shipments?status=lost')).status, 422);
  });

  it('counts parallel failures one by one and keeps no upload of a refused one', async () => {
    const { order, shipmentId } = await collected();
    const { max_attempts: max } = await deliveryState(order.id);
    const answers = await Promise.all(
      Array.from({ length: max + 2 }, () =>
        failedAttempt(operator, shipmentId, attemptBody(), png()),
      ),
    );
    assert.equal(answers.filter((res) => res.status === 201).length, max);
    assert.equal((await shipmentOf(order.id)).failed_attempts, max);
    assert.equal(imageStore.kept().length, max);
  });
});

describe('FR-22c a cancelled order is never delivered', () => {
  it('refuses every shipment action and leaves the shipment as it was', async () => {
    const { order, shipmentId } = await collected();
    // A proof recorded before the cancellation must not let the delivery through.
    await confirmed(shipmentId);
    const request = await askToCancel(world, order.id);
    const before = await shipmentOf(order.id);

    const refusedWith = async (code) => {
      imageStore.reset();
      const answers = [
        await updateStatus(operator, shipmentId, { status: 'delivered' }),
        await updateStatus(operator, shipmentId, { status: 'in_transit' }),
        await failedAttempt(operator, shipmentId, attemptBody(), png()),
        await receiptProof(operator, shipmentId, { method: 'photo' }, png()),
        await receiptCode(world.buyer, order.id),
      ];
      for (const res of answers) {
        assert.equal(res.status, 409);
        assert.equal(res.body.code, code);
      }
      assert.equal(imageStore.uploads.length, 0);
      assert.deepEqual(await shipmentOf(order.id), before);
      assert.equal((await proofsOf(shipmentId)).length, 1);
    };

    await refusedWith('ORDER_CANCELLATION_PENDING');
    await approveCancel(refundsAdmin, request.id);
    await refusedWith('ORDER_CANCELLED');
    assert.equal((await deliveryState(order.id)).delivered_at, null);
  });
});

describe('FR-26d, FR-29c the parties’ timeline', () => {
  it('shows each party their side and no contact details', async () => {
    const { order, shipmentId } = await collected();
    await updateStatus(operator, shipmentId, { status: 'in_transit', notes: 'test_staff only' });
    await query(`UPDATE users SET mobile_number = '01811111111' WHERE id = $1`, [world.buyer.id]);

    const buyer = await orderShipment(world.buyer, order.id);
    const farmer = await orderShipment(world.farmer, order.id);
    assert.equal(buyer.status, 200);
    assert.equal(farmer.status, 200);
    assert.deepEqual(Object.keys(buyer.body.payload.schedule).sort(), [
      'delivery_window_end',
      'delivery_window_start',
    ]);
    assert.deepEqual(Object.keys(farmer.body.payload.schedule).sort(), [
      'pickup_window_end',
      'pickup_window_start',
    ]);
    for (const res of [buyer, farmer]) {
      assert.equal(res.body.payload.shipment.status, 'in_transit');
      assert.deepEqual(
        res.body.payload.events.map((event) => event.status),
        ['scheduled', 'in_transit'],
      );
      const text = JSON.stringify(res.body);
      for (const secret of ['01712345678', '01811111111', partner.id, partner.name, 'staff only', operator.id]) {
        assert.ok(!text.includes(secret), secret);
      }
    }
    for (const user of [world.otherBuyer, world.otherFarmer, operator]) {
      assert.equal((await orderShipment(user, order.id)).status, 404);
    }
  });

  it('answers before there is a shipment', async () => {
    const { order } = await paidOrder(world, listing, operator);
    const res = await orderShipment(world.buyer, order.id);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.shipment, null);
    assert.deepEqual(res.body.payload.events, []);
  });
});
