// Step 18, part B. FR-25c, FR-28a to FR-28f, FR-38b, FR-40g, decision 5: the pickup record, what a
// quantity difference does to the order, and the buyer's decision on an excess.
//
// Orders, pickup records, adjustments, refunds and the rows they reference stay on the database;
// accounts are retired. Uploads and payments go to stubs (uploads.js, setupEnv.js): the extra
// payment runs through the fake gateway (decisions 3 and 5). quantity_tolerance_pct is set to 5
// for this file and put back afterwards.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { auditOf, fieldsIn } from './helpers/admin.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { listingStock, movementsOf, setUpOrderParties } from './helpers/orders.js';
import { deliveryHistoryOf } from './helpers/delivery.js';
import {
  finishAtGateway,
  orderState,
  paymentsOf,
  setListingStock,
  startPaid,
  startPayment,
  payBody,
  verify,
} from './helpers/payments.js';
import {
  createRefund,
  historyOfKind,
  noticesFor,
  paidOrder,
  refundBody,
  refundsOf,
} from './helpers/refunds.js';
import { imageStore, png } from './helpers/uploads.js';
import {
  adjustmentOf,
  createPartner,
  decideAdjustment,
  dispatchedOrder,
  failedAttempt,
  money,
  orderPickupRecord,
  pickedUp,
  pickupBody,
  pickupEvidenceOf,
  pickupRecordOf,
  plannedRun,
  recordPickup,
  setTolerance,
  shipmentEventsOf,
  shipmentOf,
  snapshotOf,
  toleranceSetting,
  tomorrow,
  updateStatus,
} from './helpers/shipments.js';
import { notificationsOf } from './helpers/orders.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { resetFakeGateway } from '../src/services/fakePaymentGateway.js';

const cleanup = createCleanup();
const keep = createCleanup();

let world;
let listing;
let operator;
let refundsAdmin;
let settingsAdmin;
let partner;
let originalTolerance;

const STOCK = '1000';

const dispatched = () => dispatchedOrder(world, listing, operator, partner);
const staffDetail = (shipmentId) => as(operator, 'get', `/logistics/shipments/${shipmentId}`);
const inTransit = (shipmentId) => updateStatus(operator, shipmentId, { status: 'in_transit' });

// An order of 20 collected as `actual`.
const collectedAs = async (actual) => {
  const { order, shipmentId } = await dispatched();
  const payload = await pickedUp(operator, shipmentId, { actual_quantity: actual });
  return { order, shipmentId, payload };
};

// The buyer pays what the order still owes, through the fake gateway, with `outcome`.
const payDifference = async (orderId, outcome) => {
  const payment = await startPaid(world, orderId);
  await finishAtGateway(payment, outcome);
  const res = await verify(world.buyer, payment.id);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return { payment, outcome: res.body.payload.outcome };
};

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  listing = await world.liveListing({ available_quantity: STOCK });
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  refundsAdmin = await createAdmin(['refunds']);
  settingsAdmin = await createAdmin(['settings']);
  partner = await createPartner(operator);
  originalTolerance = await toleranceSetting();
  await setTolerance('5', settingsAdmin.id);
});

beforeEach(async () => {
  await resetRateLimits();
  resetFakeGateway();
  imageStore.reset();
  await setListingStock(listing.id, STOCK);
});

after(async () => {
  try {
    resetFakeGateway();
    await setTolerance(originalTolerance.json, settingsAdmin.id, 'restore');
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-28a to FR-28c recording the pickup', () => {
  it('is for logistics staff and validates the body', async () => {
    const id = randomUUID();
    for (const user of [world.buyer, world.farmer, refundsAdmin]) {
      assert.equal((await recordPickup(user, id)).status, 403);
      assert.equal((await recordPickup(user, id, pickupBody(), png())).status, 403);
    }
    assert.equal(imageStore.uploads.length, 0);

    assert.deepEqual(fieldsIn(await recordPickup(operator, id, {})), [
      'actual_quantity',
      'farmer_acknowledged',
      'operator_grade',
      'package_count',
    ]);
    const refused = {
      actual_quantity: ['0', '-1', '1.2345', 12, 'abc'],
      package_count: [0, 'two', 100_001],
      operator_grade: ['D', 'a', ''],
      farmer_acknowledged: ['yes', 1],
      picked_up_at: [tomorrow(), '2026-01-01 10:00', 'not a time'],
    };
    for (const [field, values] of Object.entries(refused)) {
      for (const value of values) {
        const res = await recordPickup(operator, id, pickupBody({ [field]: value }));
        assert.equal(res.status, 422, `${field}=${value}`);
        assert.deepEqual(fieldsIn(res), [field], `${field}=${value}`);
      }
    }
    // The weight is the server's; a client total is never read.
    assert.equal((await recordPickup(operator, id, pickupBody({ actual_kg: '1' }))).status, 404);
  });

  it('needs a dispatched run and a shipment not collected yet', async () => {
    const { order } = await paidOrder(world, listing, operator);
    await plannedRun(world, operator, partner, [order.id]);
    const { id } = await shipmentOf(order.id);
    assert.equal((await recordPickup(operator, id)).body.code, 'DELIVERY_RUN_NOT_DISPATCHED');

    const { shipmentId } = await dispatched();
    await pickedUp(operator, shipmentId);
    const again = await recordPickup(operator, shipmentId, pickupBody(), png());
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'INVALID_SHIPMENT_STATUS');
    assert.equal(imageStore.uploads.length, 0);
  });

  it('needs handover evidence: a photo, the farmer acknowledging, or both (FR-28c)', async () => {
    const { shipmentId } = await dispatched();
    const none = await recordPickup(operator, shipmentId, pickupBody({ farmer_acknowledged: false }));
    assert.equal(none.status, 422);
    assert.equal(none.body.code, 'HANDOVER_EVIDENCE_REQUIRED');
    assert.deepEqual(fieldsIn(none), ['evidence']);
    assert.equal(await pickupRecordOf(shipmentId), null);

    const notImage = await recordPickup(
      operator,
      shipmentId,
      pickupBody({ farmer_acknowledged: false }),
      Buffer.from('plain text, not an image'),
    );
    assert.equal(notImage.status, 422);
    assert.equal(imageStore.uploads.length, 0);

    const res = await recordPickup(
      operator,
      shipmentId,
      pickupBody({ farmer_acknowledged: false }),
      png(),
    );
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.payload.pickup_record.evidence_count, 1);
    const record = await pickupRecordOf(shipmentId);
    assert.equal(record.farmer_acknowledged, false);
    const [evidence] = await pickupEvidenceOf(record.id);
    // FR-40d: private, and served to staff only by a short-lived link.
    assert.equal(evidence.bucket, 'private');
    assert.equal(evidence.uploaded_by, operator.id);
    assert.equal(imageStore.uploads[0].isPublic, false);
    const detail = await staffDetail(shipmentId);
    assert.equal(detail.status, 200);
    assert.match(detail.body.payload.pickup_record.evidence[0].file.url, /^https:\/\/signed\.test\//);
  });

  it('records time, packages, quantity and grade and moves the shipment and order', async () => {
    const { order, shipmentId } = await dispatched();
    const res = await recordPickup(operator, shipmentId, pickupBody({ package_count: 3 }));
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const { pickup_record: record, quantity_adjustment: adjustment, shipment } = res.body.payload;
    assert.equal(adjustment, null);
    assert.equal(record.package_count, 3);
    assert.equal(record.actual_quantity, '20.000');
    assert.equal(record.operator_grade, 'B');
    assert.equal(record.recorded_by, operator.id);
    assert.equal(shipment.status, 'picked_up');
    assert.equal(shipment.delivery_status, 'picked_up');

    // The weight comes from the order's unit, in SQL.
    const [{ kg }] = await query(
      `SELECT round(20 * s.unit_kg_equivalent, 3)::text AS kg
         FROM orders o JOIN order_snapshots s ON s.id = o.current_snapshot_id WHERE o.id = $1`,
      [order.id],
    );
    assert.equal(record.actual_kg, kg);
    const events = await shipmentEventsOf(shipmentId);
    assert.deepEqual(events.at(-1), {
      status: 'picked_up',
      reason: null,
      notes: null,
      recorded_by: operator.id,
    });
    const history = await deliveryHistoryOf(order.id);
    assert.equal(history.at(-1).to_value, 'picked_up');
    for (const user of [world.buyer, world.farmer]) {
      assert.equal((await notificationsOf(user.id, 'shipment.picked_up', order.id)).length, 1);
    }
    assert.equal(await adjustmentOf(order.id), null);
    // Nothing held back: the goods may leave.
    assert.equal((await inTransit(shipmentId)).status, 201);
  });

  it('is shown to both parties, without the operator, and to nobody else', async () => {
    const { order, shipmentId } = await dispatched();
    const before = await orderPickupRecord(world.buyer, order.id);
    assert.equal(before.status, 200);
    assert.equal(before.body.payload.pickup_record, null);
    assert.equal(before.body.payload.quantity_adjustment, null);

    await pickedUp(operator, shipmentId, { actual_quantity: '10' });
    for (const [user, role] of [
      [world.buyer, 'buyer'],
      [world.farmer, 'farmer'],
    ]) {
      const res = await orderPickupRecord(user, order.id);
      assert.equal(res.status, 200);
      const { payload } = res.body;
      assert.equal(payload.my_role, role);
      assert.equal(payload.pickup_record.actual_quantity, '10.000');
      assert.equal(payload.pickup_record.recorded_by, undefined);
      assert.equal(payload.quantity_adjustment.kind, 'shortage');
      assert.equal(payload.quantity_tolerance_pct, '5.00');
    }
    for (const user of [world.otherBuyer, world.otherFarmer, operator]) {
      const res = await orderPickupRecord(user, order.id);
      assert.equal(res.status, 404);
      assert.equal(res.body.code, 'ORDER_NOT_FOUND');
    }
    assert.equal((await orderPickupRecord(world.buyer, randomUUID())).status, 404);
  });
});

describe('FR-28d, FR-28f, FR-25c a shortage', () => {
  it('beyond the tolerance creates a requested refund for the shortage', async () => {
    const { order, payload } = await collectedAs('10');
    const snapshot = await snapshotOf(order.id);
    const value = await money('(20 - 10) * $1::numeric', [snapshot.unit_price]);

    const [refund] = await refundsOf(order.id);
    assert.equal(refund.category, 'shortage');
    assert.equal(refund.status, 'requested');
    assert.equal(refund.amount, value);
    assert.equal(refund.affects_product_value, true);
    assert.equal(refund.requested_by, operator.id);

    const adjustment = await adjustmentOf(order.id);
    assert.equal(adjustment.kind, 'shortage');
    assert.equal(adjustment.within_tolerance, false);
    assert.equal(adjustment.refund_id, refund.id);
    assert.equal(adjustment.price_adjustment, `-${value}`);
    assert.equal(adjustment.buyer_decision, null);
    assert.equal(payload.quantity_adjustment.refund_amount, value);

    assert.equal(
      (await noticesFor(world.buyer.id, 'refund.requested', 'refund', refund.id)).length,
      1,
    );
    const refundHistory = await historyOfKind(order.id, 'refund');
    assert.deepEqual(refundHistory.at(-1), {
      from_value: null,
      to_value: 'requested',
      actor_type: 'user',
      actor_id: operator.id,
      reason: 'shortage',
    });
    const [audit] = await auditOf('refund', refund.id);
    assert.equal(audit.action, 'refund.create');
    // The order is not repriced: the refund carries the shortage (no new snapshot).
    assert.equal((await snapshotOf(order.id)).version, snapshot.version);
    assert.equal((await orderState(order.id)).payment_status, 'paid');
  });

  it('is refunded within the cap: never more than the payment still holds', async () => {
    const { order, payment } = await paidOrder(world, listing, operator);
    const run = await plannedRun(world, operator, partner, [order.id]);
    await as(operator, 'post', `/logistics/delivery-runs/${run.id}/dispatch`).send({});
    const { id: shipmentId } = await shipmentOf(order.id);
    // An earlier refund leaves 5.00 on the payment.
    const earlier = await money('$1::numeric - 5', [payment.amount]);
    const created = await createRefund(
      refundsAdmin,
      refundBody(payment.id, { amount: earlier, affects_product_value: false }),
    );
    assert.equal(created.status, 201, JSON.stringify(created.body));

    await pickedUp(operator, shipmentId, { actual_quantity: '10' });
    const shortage = (await refundsOf(order.id)).find((row) => row.category === 'shortage');
    assert.equal(shortage.amount, '5.00');
    const [{ within }] = await query(
      `SELECT sum(r.amount) = p.amount AS within
         FROM refunds r JOIN payments p ON p.id = r.payment_id
        WHERE r.payment_id = $1 AND r.status <> 'failed'
        GROUP BY p.amount`,
      [payment.id],
    );
    assert.equal(within, true);
    // The adjustment still records the full value of what was missing.
    const value = await money('(20 - 10) * $1::numeric', [(await snapshotOf(order.id)).unit_price]);
    assert.equal((await adjustmentOf(order.id)).price_adjustment, `-${value}`);
  });

  it('within the tolerance leaves the order as agreed', async () => {
    const { order } = await collectedAs('19.5');
    const adjustment = await adjustmentOf(order.id);
    assert.equal(adjustment.kind, 'shortage');
    assert.equal(adjustment.within_tolerance, true);
    assert.equal(adjustment.refund_id, null);
    assert.equal(adjustment.price_adjustment, '0.00');
    assert.deepEqual(await refundsOf(order.id), []);
    for (const user of [world.buyer, world.farmer]) {
      assert.equal(
        (await notificationsOf(user.id, 'quantity_adjustment.recorded', order.id)).length,
        1,
      );
    }
  });
});

describe('FR-28d, FR-38b the tolerance comes from the order snapshot', () => {
  it('a later change to the setting does not move an order already placed', async () => {
    // Placed and paid under 5%.
    const earlier = await paidOrder(world, listing, operator);
    try {
      await setTolerance('50', settingsAdmin.id);
      const later = await paidOrder(world, listing, operator);
      assert.equal((await snapshotOf(earlier.order.id)).quantity_tolerance_pct, '5.00');
      assert.equal((await snapshotOf(later.order.id)).quantity_tolerance_pct, '50.00');

      const run = await plannedRun(world, operator, partner, [earlier.order.id, later.order.id]);
      await as(operator, 'post', `/logistics/delivery-runs/${run.id}/dispatch`).send({});
      // 16 of 20 is 20% short: beyond 5%, within 50%, whatever the setting says today.
      for (const { order } of [earlier, later]) {
        await pickedUp(operator, (await shipmentOf(order.id)).id, { actual_quantity: '16' });
      }
      assert.equal((await adjustmentOf(earlier.order.id)).within_tolerance, false);
      assert.equal((await refundsOf(earlier.order.id)).length, 1);
      assert.equal((await adjustmentOf(later.order.id)).within_tolerance, true);
      assert.deepEqual(await refundsOf(later.order.id), []);
    } finally {
      await setTolerance('5', settingsAdmin.id);
    }
  });
});

describe('FR-28e, decision 5 an excess', () => {
  it('within the tolerance ships at no charge and comes off the listing', async () => {
    const { order, shipmentId } = await collectedAs('21');
    const adjustment = await adjustmentOf(order.id);
    assert.equal(adjustment.kind, 'excess');
    assert.equal(adjustment.within_tolerance, true);
    assert.equal(adjustment.extra_charge, null);
    assert.equal(adjustment.buyer_decision, null);
    assert.equal(adjustment.price_adjustment, '0.00');
    // The order's 20 were reserved when it was accepted; the extra 1 comes off now.
    assert.equal(await listingStock(listing.id), '979.000');
    const movements = await movementsOf(order.id);
    assert.deepEqual(movements.at(-1), {
      delta: '-1.000',
      reason: 'pickup_adjustment',
      actor_id: operator.id,
    });
    assert.equal((await inTransit(shipmentId)).status, 201);
  });

  it('never takes the listing below zero', async () => {
    const { order, shipmentId } = await dispatched();
    await setListingStock(listing.id, '0.5');
    await pickedUp(operator, shipmentId, { actual_quantity: '21' });
    assert.equal(await listingStock(listing.id), '0.000');
    assert.equal((await movementsOf(order.id)).at(-1).delta, '-0.500');
  });

  it('beyond the tolerance ships only after the second payment for the difference succeeds', async () => {
    const { order, shipmentId, payload } = await collectedAs('25');
    const before = await snapshotOf(order.id);
    const adjustment = await adjustmentOf(order.id);
    assert.equal(adjustment.kind, 'excess');
    assert.equal(adjustment.within_tolerance, false);
    assert.equal(adjustment.buyer_decision, 'pending');
    assert.equal(payload.quantity_adjustment.extra_charge, adjustment.extra_charge);
    assert.equal(
      (await notificationsOf(world.buyer.id, 'quantity_adjustment.decision_needed', order.id))
        .length,
      1,
    );
    assert.equal(
      (await notificationsOf(world.farmer.id, 'quantity_adjustment.decision_needed', order.id))
        .length,
      0,
    );
    // Not decided: nothing leaves, and no stock moves yet.
    assert.equal((await inTransit(shipmentId)).body.code, 'EXCESS_DECISION_PENDING');
    const attempt = await failedAttempt(operator, shipmentId, {
      kind: 'delivery',
      reason: 'test_reason closed',
      rescheduled_to: tomorrow(),
    });
    assert.equal(attempt.body.code, 'EXCESS_DECISION_PENDING');
    assert.equal(await listingStock(listing.id), '980.000');
    // Nothing is owed yet, so there is nothing to pay.
    const early = await startPayment(world.buyer, order.id, await payBody(world, order.id));
    assert.equal(early.body.code, 'ALREADY_PAID');

    const approved = await decideAdjustment(world.buyer, adjustment.id, 'approve');
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    const after = await snapshotOf(order.id);
    assert.equal(after.version, before.version + 1);
    assert.equal(after.quantity, '25.000');
    // The amount shown at pickup is exactly what the new terms add.
    const difference = await money('$1::numeric - $2::numeric', [
      after.total_payable,
      before.total_payable,
    ]);
    assert.equal(adjustment.extra_charge, difference);
    assert.equal(approved.body.payload.amount_due, difference);
    assert.equal(approved.body.payload.snapshot_version, after.version);
    assert.equal(approved.body.payload.quantity_adjustment.buyer_decision, 'approved');
    assert.equal(approved.body.payload.quantity_adjustment.price_adjustment, difference);
    assert.equal(await listingStock(listing.id), '975.000');
    assert.equal((await movementsOf(order.id)).at(-1).reason, 'pickup_adjustment');

    // Approved but unpaid: still held.
    assert.equal((await inTransit(shipmentId)).body.code, 'EXTRA_PAYMENT_PENDING');
    const failed = await payDifference(order.id, 'failed');
    assert.equal(failed.outcome, 'closed');
    assert.equal((await inTransit(shipmentId)).body.code, 'EXTRA_PAYMENT_PENDING');

    const paid = await payDifference(order.id, 'succeeded');
    assert.equal(paid.outcome, 'applied');
    assert.equal(paid.payment.amount, difference);
    const payments = await paymentsOf(order.id);
    assert.deepEqual(
      payments.map((row) => row.status),
      ['succeeded', 'failed', 'succeeded'],
    );
    // Decision 5: the order stays paid; only the difference was charged.
    assert.equal((await orderState(order.id)).payment_status, 'paid');
    assert.equal(
      (await noticesFor(operator.id, 'quantity_adjustment.extra_paid', 'payment', paid.payment.id))
        .length,
      1,
    );
    assert.equal((await inTransit(shipmentId)).status, 201);
  });

  it('declined: only the ordered quantity ships and nothing more is owed', async () => {
    const { order, shipmentId } = await collectedAs('25');
    const before = await snapshotOf(order.id);
    const { id } = await adjustmentOf(order.id);
    const res = await decideAdjustment(world.buyer, id, 'decline');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.payload.quantity_adjustment.buyer_decision, 'declined');
    assert.equal(res.body.payload.quantity_adjustment.price_adjustment, '0.00');
    assert.equal((await snapshotOf(order.id)).version, before.version);
    assert.equal(await listingStock(listing.id), '980.000');
    for (const user of [world.buyer, world.farmer]) {
      assert.equal(
        (await notificationsOf(user.id, 'quantity_adjustment.declined', order.id)).length,
        1,
      );
    }
    assert.equal(
      (await noticesFor(operator.id, 'quantity_adjustment.declined', 'order', order.id)).length,
      1,
    );
    const pay = await startPayment(world.buyer, order.id, await payBody(world, order.id));
    assert.equal(pay.body.code, 'ALREADY_PAID');
    assert.equal((await inTransit(shipmentId)).status, 201);
    // Decided once.
    const again = await decideAdjustment(world.buyer, id, 'approve');
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'QUANTITY_ADJUSTMENT_DECIDED');
  });

  it('parallel decisions on one adjustment: exactly one is applied', async () => {
    const { order } = await collectedAs('25');
    const before = await snapshotOf(order.id);
    const { id } = await adjustmentOf(order.id);
    const results = await Promise.all([
      decideAdjustment(world.buyer, id, 'approve'),
      decideAdjustment(world.buyer, id, 'decline'),
      decideAdjustment(world.buyer, id, 'approve'),
      decideAdjustment(world.buyer, id, 'decline'),
    ]);
    assert.deepEqual(
      results.map((res) => res.status).sort(),
      [200, 409, 409, 409],
      JSON.stringify(results.map((res) => res.body)),
    );
    for (const res of results.filter((item) => item.status === 409)) {
      assert.equal(res.body.code, 'QUANTITY_ADJUSTMENT_DECIDED');
    }
    const winner = results.find((res) => res.status === 200).body.payload.quantity_adjustment;
    const adjustment = await adjustmentOf(order.id);
    assert.equal(adjustment.buyer_decision, winner.buyer_decision);
    const [{ versions }] = await query(
      'SELECT count(*)::int AS versions FROM order_snapshots WHERE order_id = $1',
      [order.id],
    );
    const approved = winner.buyer_decision === 'approved';
    assert.equal(versions, before.version + (approved ? 1 : 0));
    assert.equal(
      (await movementsOf(order.id)).filter((row) => row.reason === 'pickup_adjustment').length,
      approved ? 1 : 0,
    );
  });

  it("is the order's buyer's: anyone else gets 404", async () => {
    const { order } = await collectedAs('25');
    const { id } = await adjustmentOf(order.id);
    const outsiders = [world.otherBuyer, world.farmer, world.otherFarmer, operator, refundsAdmin];
    for (const user of outsiders) {
      for (const action of ['approve', 'decline']) {
        const res = await decideAdjustment(user, id, action);
        assert.equal(res.status, 404, `${action} by ${user.id}`);
        assert.equal(res.body.code, 'QUANTITY_ADJUSTMENT_NOT_FOUND');
      }
    }
    assert.equal((await adjustmentOf(order.id)).buyer_decision, 'pending');
    assert.equal((await decideAdjustment(world.buyer, randomUUID(), 'approve')).status, 404);
    assert.equal((await decideAdjustment(world.buyer, 'not-a-uuid', 'approve')).status, 422);
  });

  it('only an excess beyond the tolerance is decided by the buyer', async () => {
    const short = await collectedAs('10');
    const within = await collectedAs('21');
    for (const { order } of [short, within]) {
      const { id } = await adjustmentOf(order.id);
      const res = await decideAdjustment(world.buyer, id, 'approve');
      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'QUANTITY_ADJUSTMENT_NOT_DECIDABLE');
    }
  });

  it('refuses an excess whose total would not fit', async () => {
    const { order, shipmentId } = await dispatched();
    const res = await recordPickup(
      operator,
      shipmentId,
      pickupBody({ actual_quantity: '99999999999.999' }),
    );
    assert.equal(res.status, 422);
    assert.equal(res.body.code, 'QUANTITY_TOO_LARGE');
    assert.equal(await pickupRecordOf(shipmentId), null);
    assert.equal(await adjustmentOf(order.id), null);
  });
});
