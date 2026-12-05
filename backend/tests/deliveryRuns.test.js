// Step 18, part A. FR-22c, FR-22f, FR-23f, FR-27a, FR-27b, FR-27f: delivery partners and runs.
//
// Orders, shipments, runs, partners and the rows they reference stay on the database; accounts are
// retired. No real provider is called (setupEnv.js).
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { fieldsIn } from './helpers/admin.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { notificationsOf, setUpOrderParties } from './helpers/orders.js';
import { findInStage } from './helpers/delivery.js';
import { readyOrder, setListingStock } from './helpers/payments.js';
import { paidOrder } from './helpers/refunds.js';
import {
  addToRun,
  askToCancel,
  cancelAfterPayment,
  createPartner,
  createRun,
  markPickedUp,
  partnerBody,
  plannedRun,
  rejectCancel,
  runAction,
  runBody,
  runStatus,
  shipmentEventsOf,
  shipmentOf,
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

const paid = async () => (await paidOrder(world, listing, operator)).order;
const outsiders = () => [world.buyer, world.farmer, refundsAdmin];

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

describe('FR-27b delivery partners', () => {
  it('are for logistics staff only', async () => {
    for (const user of outsiders()) {
      assert.equal((await as(user, 'get', '/logistics/delivery-partners')).status, 403);
      const created = await as(user, 'post', '/logistics/delivery-partners').send(partnerBody());
      assert.equal(created.status, 403);
      const changed = await as(user, 'patch', `/logistics/delivery-partners/${partner.id}`).send({
        is_active: false,
      });
      assert.equal(changed.status, 403);
    }
  });

  it('validates, creates, lists and changes a record', async () => {
    const empty = await as(operator, 'post', '/logistics/delivery-partners').send({});
    assert.equal(empty.status, 422);
    assert.deepEqual(fieldsIn(empty), ['contact_phone', 'name']);
    const phone = await as(operator, 'post', '/logistics/delivery-partners').send(
      partnerBody({ contact_phone: '12345' }),
    );
    assert.deepEqual(fieldsIn(phone), ['contact_phone']);

    const created = await createPartner(logisticsAdmin, { notes: 'test_nights only' });
    assert.equal(created.vehicle_type, 'pickup van');
    assert.equal(created.is_active, true);

    const url = `/logistics/delivery-partners/${created.id}`;
    assert.equal((await as(operator, 'patch', url).send({})).status, 422);
    assert.equal((await as(operator, 'patch', url).send({ name: null })).status, 422);
    const changed = await as(operator, 'patch', url).send({ is_active: false, notes: null });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.payload.is_active, false);
    assert.equal(changed.body.payload.notes, null);
    assert.equal(changed.body.payload.name, created.name);

    const list = await as(operator, 'get', '/logistics/delivery-partners?is_active=false&limit=100');
    assert.equal(list.status, 200);
    assert.ok(list.body.payload.items.every((item) => item.is_active === false));
    assert.ok(list.body.payload.pagination.total >= 1);

    const missing = await as(operator, 'patch', `/logistics/delivery-partners/${randomUUID()}`).send(
      { is_active: true },
    );
    assert.equal(missing.status, 404);
  });
});

describe('FR-27a creating a run', () => {
  it('is for logistics staff and validates the body', async () => {
    for (const user of outsiders()) {
      assert.equal((await createRun(user, runBody(world, partner, [randomUUID()]))).status, 403);
      assert.equal((await as(user, 'get', '/logistics/delivery-runs')).status, 403);
      assert.equal((await addToRun(user, randomUUID(), randomUUID())).status, 403);
      for (const action of ['dispatch', 'complete', 'cancel']) {
        assert.equal((await runAction(user, randomUUID(), action)).status, 403);
      }
    }
    const empty = await createRun(operator, {});
    assert.equal(empty.status, 422);
    assert.deepEqual(fieldsIn(empty), ['district_id', 'order_ids', 'partner_id', 'run_date']);

    const id = randomUUID();
    const twice = await createRun(operator, runBody(world, partner, [id, id.toUpperCase()]));
    assert.deepEqual(fieldsIn(twice), ['order_ids']);
    const none = await createRun(operator, runBody(world, partner, []));
    assert.deepEqual(fieldsIn(none), ['order_ids']);

    const past = await createRun(
      operator,
      runBody(world, partner, [id], { run_date: '2020-01-01' }),
    );
    assert.equal(past.body.code, 'RUN_DATE_PASSED');
    const noPartner = await createRun(operator, runBody(world, { id }, [id]));
    assert.equal(noPartner.body.code, 'DELIVERY_PARTNER_NOT_FOUND');
    const noOrder = await createRun(operator, runBody(world, partner, [id]));
    assert.equal(noOrder.status, 422);
    assert.deepEqual(fieldsIn(noOrder), ['order_ids.0']);

    const off = await createPartner(operator);
    await as(operator, 'patch', `/logistics/delivery-partners/${off.id}`).send({ is_active: false });
    const inactive = await createRun(operator, runBody(world, off, [id]));
    assert.equal(inactive.body.code, 'DELIVERY_PARTNER_INACTIVE');
  });

  it('refuses an unpaid order, and then assigns none of the others (FR-23f)', async () => {
    const good = await paid();
    const unpaid = await readyOrder(world, listing, operator);
    const res = await createRun(operator, runBody(world, partner, [good.id, unpaid.id]));
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'ORDER_NOT_PAID');
    assert.deepEqual(fieldsIn(res), ['order_ids.1']);
    assert.equal(await shipmentOf(good.id), null);
    assert.equal(await shipmentOf(unpaid.id), null);

    const run = await plannedRun(world, operator, partner, [good.id]);
    const added = await addToRun(operator, run.id, unpaid.id);
    assert.equal(added.status, 409);
    assert.equal(added.body.code, 'ORDER_NOT_PAID');
    assert.equal(await shipmentOf(unpaid.id), null);
  });

  it('refuses a cancelled order and one waiting for a decision (FR-22c)', async () => {
    const pending = await paid();
    await askToCancel(world, pending.id);
    const cancelled = await paid();
    await cancelAfterPayment(world, refundsAdmin, cancelled.id);
    const run = await plannedRun(world, operator, partner, [(await paid()).id]);

    for (const [order, code] of [
      [pending, 'ORDER_CANCELLATION_PENDING'],
      [cancelled, 'ORDER_CANCELLED'],
    ]) {
      const created = await createRun(operator, runBody(world, partner, [order.id]));
      assert.equal(created.body.code, code);
      assert.equal((await addToRun(operator, run.id, order.id)).body.code, code);
      assert.equal(await shipmentOf(order.id), null);
    }
  });

  it('assigns paid orders, tells both parties and shows the run (FR-27f)', async () => {
    const first = await paid();
    const second = await paid();
    assert.notEqual(await findInStage(operator, 'awaiting_assignment', first.id), null);

    const run = await plannedRun(world, operator, partner, [first.id]);
    assert.equal(run.status, 'planned');
    assert.equal(run.run_date, '2090-01-15');
    assert.equal(run.vehicle_reg, 'test_DHA-11');
    const added = await addToRun(operator, run.id, second.id);
    assert.equal(added.status, 201);
    assert.equal(added.body.payload.shipments.length, 2);
    assert.equal(added.body.payload.shipment_count, 2);

    const shipment = await shipmentOf(first.id);
    assert.equal(shipment.status, 'scheduled');
    assert.equal(shipment.run_id, run.id);
    assert.equal(shipment.partner_id, partner.id);
    assert.deepEqual(await shipmentEventsOf(shipment.id), [
      { status: 'scheduled', reason: null, notes: null, recorded_by: operator.id },
    ]);
    for (const user of [world.buyer, world.farmer]) {
      const [notice] = await notificationsOf(user.id, 'shipment.assigned', first.id);
      assert.deepEqual(Object.keys(notice.params).sort(), ['order_id', 'order_number', 'run_date']);
    }
    assert.equal(await findInStage(operator, 'awaiting_assignment', first.id), null);

    const detail = await as(operator, 'get', `/logistics/delivery-runs/${run.id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.payload.partner_contact_phone, '01712345678');
    const list = await as(
      operator,
      'get',
      `/logistics/delivery-runs?partner_id=${partner.id}&status=planned&run_date=2090-01-15&limit=100`,
    );
    assert.ok(list.body.payload.items.some((item) => item.id === run.id));
    assert.equal((await as(operator, 'get', `/logistics/delivery-runs/${randomUUID()}`)).status, 404);
    assert.equal((await addToRun(operator, randomUUID(), first.id)).status, 404);
  });
});

describe('FR-27a one order, one run', () => {
  const assignments = async (orderId) => {
    const [row] = await query('SELECT count(*)::int AS total FROM shipments WHERE order_id = $1', [
      orderId,
    ]);
    return row.total;
  };

  it('refuses a second run for an assigned order', async () => {
    const order = await paid();
    const run = await plannedRun(world, operator, partner, [order.id]);
    const again = await createRun(operator, runBody(world, partner, [order.id]));
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'ORDER_ALREADY_ASSIGNED');
    assert.equal((await addToRun(operator, run.id, order.id)).body.code, 'ORDER_ALREADY_ASSIGNED');
  });

  it('lets only one of several parallel runs take an order', async () => {
    const order = await paid();
    const answers = await Promise.all(
      Array.from({ length: 4 }, () => createRun(operator, runBody(world, partner, [order.id]))),
    );
    assert.deepEqual(answers.map((res) => res.status).sort(), [201, 409, 409, 409]);
    assert.equal(await assignments(order.id), 1);
    const winner = answers.find((res) => res.status === 201).body.payload;
    assert.equal((await shipmentOf(order.id)).run_id, winner.id);
    assert.equal((await shipmentEventsOf((await shipmentOf(order.id)).id)).length, 1);
  });

  it('settles parallel runs that name the same orders in opposite order', async () => {
    const a = await paid();
    const b = await paid();
    const answers = await Promise.all([
      createRun(operator, runBody(world, partner, [a.id, b.id])),
      createRun(operator, runBody(world, partner, [b.id, a.id])),
    ]);
    assert.deepEqual(answers.map((res) => res.status).sort(), [201, 409]);
    assert.equal((await shipmentOf(a.id)).run_id, (await shipmentOf(b.id)).run_id);
  });

  it('lets only one of two planned runs add an order at the same time', async () => {
    const first = await plannedRun(world, operator, partner, [(await paid()).id]);
    const second = await plannedRun(world, operator, partner, [(await paid()).id]);
    const order = await paid();
    const answers = await Promise.all([
      addToRun(operator, first.id, order.id),
      addToRun(operator, second.id, order.id),
    ]);
    assert.deepEqual(answers.map((res) => res.status).sort(), [201, 409]);
    assert.equal(await assignments(order.id), 1);
  });
});

describe('FR-27a, FR-22c dispatching', () => {
  it('leaves a planned run only once', async () => {
    const order = await paid();
    const run = await plannedRun(world, operator, partner, [order.id]);
    const res = await runAction(operator, run.id, 'dispatch');
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.status, 'dispatched');
    assert.deepEqual(res.body.payload.excluded_order_ids, []);
    const again = await runAction(operator, run.id, 'dispatch');
    assert.equal(again.body.code, 'DELIVERY_RUN_WRONG_STATUS');
    const late = await addToRun(operator, run.id, (await paid()).id);
    assert.equal(late.body.code, 'DELIVERY_RUN_WRONG_STATUS');
    assert.equal((await runAction(operator, randomUUID(), 'dispatch')).status, 404);
  });

  it('waits for an undecided cancellation and leaves out a cancelled order', async () => {
    const stays = await paid();
    const goes = await paid();
    const run = await plannedRun(world, operator, partner, [stays.id, goes.id]);
    const request = await askToCancel(world, goes.id);

    const held = await runAction(operator, run.id, 'dispatch');
    assert.equal(held.status, 409);
    assert.equal(held.body.code, 'ORDER_CANCELLATION_PENDING');
    assert.equal(await runStatus(run.id), 'planned');

    await rejectCancel(refundsAdmin, request.id);
    await cancelAfterPayment(world, refundsAdmin, goes.id);
    const before = await shipmentOf(goes.id);
    const res = await runAction(operator, run.id, 'dispatch');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.payload.excluded_order_ids, [goes.id]);
    assert.deepEqual(await shipmentOf(goes.id), before);
  });

  it('refuses a run whose orders were all cancelled', async () => {
    const order = await paid();
    const run = await plannedRun(world, operator, partner, [order.id]);
    await cancelAfterPayment(world, refundsAdmin, order.id);
    const res = await runAction(operator, run.id, 'dispatch');
    assert.equal(res.body.code, 'DELIVERY_RUN_EMPTY');
    assert.equal(await runStatus(run.id), 'planned');
  });
});

describe('FR-27a completing and FR-22f cancelling a run', () => {
  const settle = (orderId) =>
    query(`UPDATE shipments SET status = 'delivery_exception' WHERE order_id = $1`, [orderId]);

  it('completes only when no live shipment is still open', async () => {
    const open = await paid();
    const dead = await paid();
    const run = await plannedRun(world, operator, partner, [open.id, dead.id]);
    assert.equal(
      (await runAction(operator, run.id, 'complete')).body.code,
      'DELIVERY_RUN_WRONG_STATUS',
    );
    await runAction(operator, run.id, 'dispatch');
    await cancelAfterPayment(world, refundsAdmin, dead.id);

    const early = await runAction(operator, run.id, 'complete');
    assert.equal(early.body.code, 'DELIVERY_RUN_HAS_OPEN_SHIPMENTS');
    assert.equal(early.body.errors.length, 1);

    await settle(open.id);
    const res = await runAction(operator, run.id, 'complete');
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.status, 'completed');
    assert.equal(
      (await runAction(operator, run.id, 'cancel')).body.code,
      'DELIVERY_RUN_WRONG_STATUS',
    );
  });

  it('releases the orders, tells both parties and lets another run take them', async () => {
    const live = await paid();
    const dead = await paid();
    const run = await plannedRun(world, operator, partner, [live.id, dead.id]);
    await runAction(operator, run.id, 'dispatch');
    await cancelAfterPayment(world, refundsAdmin, dead.id);
    const deadBefore = await shipmentOf(dead.id);

    const res = await runAction(operator, run.id, 'cancel');
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.status, 'cancelled');
    const released = await shipmentOf(live.id);
    assert.equal(released.run_id, null);
    assert.equal(released.partner_id, null);
    assert.deepEqual(await shipmentOf(dead.id), deadBefore);
    for (const user of [world.buyer, world.farmer]) {
      assert.equal((await notificationsOf(user.id, 'shipment.run_cancelled', live.id)).length, 1);
      assert.equal((await notificationsOf(user.id, 'shipment.run_cancelled', dead.id)).length, 0);
    }
    assert.notEqual(await findInStage(operator, 'awaiting_assignment', live.id), null);

    const next = await plannedRun(world, operator, partner, [live.id]);
    const moved = await shipmentOf(live.id);
    assert.equal(moved.id, released.id);
    assert.equal(moved.run_id, next.id);
    assert.equal((await shipmentEventsOf(moved.id)).length, 2);
  });

  it('cannot be cancelled once pickup began', async () => {
    const order = await paid();
    const run = await plannedRun(world, operator, partner, [order.id]);
    await runAction(operator, run.id, 'dispatch');
    await markPickedUp(order.id);
    const res = await runAction(operator, run.id, 'cancel');
    assert.equal(res.body.code, 'DELIVERY_RUN_PICKED_UP');
    assert.equal((await shipmentOf(order.id)).run_id, run.id);
  });
});
