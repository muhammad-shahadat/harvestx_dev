// Step 18, part B. FR-14, FR-22c, FR-22e, FR-22f, FR-25a, FR-29a, FR-36h, decision 14: an
// administrator holding `logistics` reschedules a shipment in delivery exception, or cancels its
// order with a refund.
//
// Orders, shipments, refunds, cancellation requests and the rows they reference stay on the
// database; accounts are retired. Payments go through the fake gateway (setupEnv.js).
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, createCleanup } from './helpers/index.js';
import { as } from './helpers/data.js';
import { auditOf, fieldsIn } from './helpers/admin.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { listingStock, notificationsOf, setUpOrderParties } from './helpers/orders.js';
import { deliveryHistoryOf } from './helpers/delivery.js';
import { paymentsOf, setListingStock } from './helpers/payments.js';
import { cancellationRequestsOf, moneyState, noticesFor, refundsOf } from './helpers/refunds.js';
import {
  askToCancel,
  collectedOrder,
  createPartner,
  exceptionShipment,
  failedAttempt,
  money,
  receiptProof,
  resolveException,
  runAction,
  runStatus,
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
let logisticsAdmin;
let refundsAdmin;
let partner;

const failed = () => exceptionShipment(world, listing, operator, partner);
const reschedule = (overrides = {}) => ({
  resolution: 'reschedule',
  reason: 'test_reason buyer back on Sunday',
  rescheduled_to: tomorrow(),
  ...overrides,
});
const cancel = (overrides = {}) => ({
  resolution: 'cancel',
  reason: 'test_reason buyer cannot be reached',
  refund_amount: '50.00',
  ...overrides,
});

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  listing = await world.liveListing({ available_quantity: '1000' });
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  logisticsAdmin = await createAdmin(['logistics']);
  refundsAdmin = await createAdmin(['refunds']);
  partner = await createPartner(operator);
});

beforeEach(async () => {
  await resetRateLimits();
  resetFakeGateway();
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

describe('FR-22c, FR-22e, FR-29a resolving a delivery exception', () => {
  it('is for administrators holding logistics, and validates the body', async () => {
    const { order, shipmentId } = await failed();
    // An operator holds `logistics` too, but leaving an exception is an administrator's decision.
    for (const user of [operator, refundsAdmin, world.buyer, world.farmer]) {
      const res = await resolveException(user, shipmentId, reschedule());
      assert.equal(res.status, 403);
    }
    assert.equal((await shipmentOf(order.id)).status, 'delivery_exception');

    const id = randomUUID();
    assert.deepEqual(fieldsIn(await resolveException(logisticsAdmin, id, {})), [
      'reason',
      'resolution',
    ]);
    const cases = [
      [reschedule({ resolution: 'refund' }), ['resolution']],
      [reschedule({ rescheduled_to: undefined }), ['rescheduled_to']],
      [reschedule({ rescheduled_to: '2020-01-01T10:00:00Z' }), ['rescheduled_to']],
      [cancel({ refund_amount: undefined }), ['refund_amount']],
      [cancel({ refund_amount: '-1' }), ['refund_amount']],
      [cancel({ refund_amount: 10 }), ['refund_amount']],
      [cancel({ affects_product_value: 'maybe' }), ['affects_product_value']],
      [reschedule({ reason: '  ' }), ['reason']],
    ];
    for (const [body, fields] of cases) {
      const res = await resolveException(logisticsAdmin, id, body);
      assert.equal(res.status, 422, JSON.stringify(body));
      assert.deepEqual(fieldsIn(res), fields, JSON.stringify(body));
    }
    // What the other resolution needs is not asked for.
    assert.equal(
      (await resolveException(logisticsAdmin, id, reschedule({ refund_amount: 'x' }))).status,
      404,
    );
    const missing = await resolveException(logisticsAdmin, id, reschedule());
    assert.equal(missing.body.code, 'SHIPMENT_NOT_FOUND');
  });

  it('needs a shipment in delivery exception', async () => {
    const { order, shipmentId } = await collectedOrder(world, listing, operator, partner);
    for (const body of [reschedule(), cancel()]) {
      const res = await resolveException(logisticsAdmin, shipmentId, body);
      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'INVALID_SHIPMENT_STATUS');
    }
    assert.equal((await shipmentOf(order.id)).status, 'picked_up');
    assert.deepEqual(await refundsOf(order.id), []);
  });

  it('waits for a cancellation request that is still undecided', async () => {
    const { order, shipmentId } = await failed();
    await askToCancel(world, order.id);
    const res = await resolveException(logisticsAdmin, shipmentId, cancel());
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'ORDER_CANCELLATION_PENDING');
  });
});

describe('FR-22e rescheduling', () => {
  it('puts the goods back on the way with a fresh set of attempts', async () => {
    const { order, shipmentId } = await collectedOrder(world, listing, operator, partner);
    // One failed delivery, then the exception.
    const attempt = await failedAttempt(operator, shipmentId, {
      kind: 'delivery',
      reason: 'test_reason closed',
      rescheduled_to: tomorrow(),
    });
    assert.equal(attempt.status, 201, JSON.stringify(attempt.body));
    await updateStatus(operator, shipmentId, {
      status: 'delivery_exception',
      reason: 'test_reason wrong address',
    });
    assert.equal((await shipmentOf(order.id)).failed_attempts, 1);

    const when = tomorrow();
    const res = await resolveException(
      logisticsAdmin,
      shipmentId,
      reschedule({ rescheduled_to: when, reason: 'test_reason call 01712345678 first' }),
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.payload.reason_masked, true);
    const shipment = await shipmentOf(order.id);
    assert.equal(shipment.status, 'in_transit');
    assert.equal(shipment.failed_attempts, 0);
    const history = await deliveryHistoryOf(order.id);
    assert.deepEqual(
      { from: history.at(-1).from_value, to: history.at(-1).to_value },
      { from: 'delivery_exception', to: 'in_transit' },
    );
    const event = (await shipmentEventsOf(shipmentId)).at(-1);
    assert.equal(event.status, 'in_transit');
    assert.equal(event.recorded_by, logisticsAdmin.id);
    assert.doesNotMatch(event.reason, /01712345678/);
    for (const user of [world.buyer, world.farmer]) {
      const [notice] = await notificationsOf(user.id, 'shipment.rescheduled', order.id);
      assert.equal(notice.params.rescheduled_to, when);
      assert.doesNotMatch(notice.params.reason, /01712345678/);
    }
    const [audit] = await auditOf('shipment', shipmentId);
    assert.equal(audit.action, 'shipment.reschedule');
    assert.equal(audit.actor_id, logisticsAdmin.id);
    assert.equal(audit.new_values.failed_attempts, 0);

    // The delivery goes on as before, and needs its proof as before.
    const proof = await receiptProof(operator, shipmentId, { method: 'recipient_confirmation' });
    assert.equal(proof.status, 201);
    assert.equal((await updateStatus(operator, shipmentId, { status: 'delivered' })).status, 201);
  });

  it('reopens a run completed with the shipment in exception', async () => {
    const { order, run, shipmentId } = await failed();
    assert.equal((await runAction(operator, run.id, 'complete')).status, 200);
    assert.equal(await runStatus(run.id), 'completed');

    const res = await resolveException(logisticsAdmin, shipmentId, reschedule());
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(await runStatus(run.id), 'dispatched');
    const [audit] = await auditOf('shipment', shipmentId);
    assert.equal(audit.new_values.run_reopened, true);
    // The partner can work on it again: on a completed run a proof would be refused.
    const proof = await receiptProof(operator, shipmentId, { method: 'recipient_confirmation' });
    assert.equal(proof.status, 201, JSON.stringify(proof.body));
    assert.equal((await updateStatus(operator, shipmentId, { status: 'delivered' })).status, 201);
    assert.equal((await shipmentOf(order.id)).status, 'delivered');
  });
});

describe('FR-22c, FR-25a, decision 14 cancelling with a refund', () => {
  it('cancels the order and creates a requested refund for the amount entered', async () => {
    const { order, shipmentId } = await failed();
    const stock = await listingStock(listing.id);
    const res = await resolveException(
      logisticsAdmin,
      shipmentId,
      cancel({ affects_product_value: false }),
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.payload.shipment.order_status, 'cancelled');

    assert.equal((await moneyState(order.id)).order_status, 'cancelled');
    const [request] = await cancellationRequestsOf(order.id);
    assert.equal(request.status, 'approved');
    assert.equal(request.decided_by, logisticsAdmin.id);
    const [refund] = await refundsOf(order.id);
    assert.equal(refund.category, 'cancellation');
    assert.equal(refund.status, 'requested');
    assert.equal(refund.amount, '50.00');
    assert.equal(refund.affects_product_value, false);
    assert.equal(refund.cancellation_request_id, request.id);
    assert.equal(request.refund_id, refund.id);

    const event = (await shipmentEventsOf(shipmentId)).at(-1);
    assert.equal(event.status, 'delivery_exception');
    assert.equal(event.reason, 'order_cancelled');
    const audit = (await auditOf('order', order.id)).find((row) => row.action === 'order.cancel');
    assert.equal(audit.actor_id, logisticsAdmin.id);
    assert.equal(audit.new_values.refund_id, refund.id);
    // The goods were on the way: they do not go back on the listing; operations return them.
    assert.equal(await listingStock(listing.id), stock);
    assert.equal(
      (await noticesFor(operator.id, 'order.cancelled_after_payment', 'order', order.id)).length,
      1,
    );
    for (const user of [world.buyer, world.farmer]) {
      assert.equal((await notificationsOf(user.id, 'order.cancelled', order.id)).length, 1);
    }
    // Decided once.
    const again = await resolveException(logisticsAdmin, shipmentId, cancel());
    assert.equal(again.status, 409);
  });

  it('keeps the refund within what was paid, and changes nothing when it does not fit', async () => {
    const { order, shipmentId } = await failed();
    const [{ amount }] = await paymentsOf(order.id);
    const over = await money('$1::numeric + 1', [amount]);
    const res = await resolveException(logisticsAdmin, shipmentId, cancel({ refund_amount: over }));
    assert.equal(res.status, 422);
    assert.equal(res.body.code, 'REFUND_ABOVE_PAID');
    assert.equal((await moneyState(order.id)).order_status, 'confirmed');
    assert.deepEqual(await refundsOf(order.id), []);
    assert.deepEqual(await cancellationRequestsOf(order.id), []);
    assert.equal((await shipmentOf(order.id)).status, 'delivery_exception');

    const none = await resolveException(logisticsAdmin, shipmentId, cancel({ refund_amount: '0' }));
    assert.equal(none.status, 200, JSON.stringify(none.body));
    assert.deepEqual(await refundsOf(order.id), []);
  });
});
