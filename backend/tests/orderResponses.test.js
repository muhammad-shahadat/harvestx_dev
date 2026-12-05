// FR-20b, FR-20d, FR-20e, FR-20f, FR-19e, FR-21a, FR-22a, FR-14, FR-3h (decisions 15 and 19): the
// farmer accepts, rejects or proposes changes; the buyer confirms or declines them.
//
// Orders, snapshots, reservations, stock movements, history and policy acknowledgements are
// append-only or referenced by append-only rows, so they stay on the database with the listings,
// profiles, upazilas and policies they point at. The accounts are retired afterwards; coverage
// rows are deleted.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { fieldsIn } from './helpers/admin.js';
import { retireTestAccounts } from './helpers/staff.js';
import {
  act,
  historyOf,
  listingStock,
  movementsOf,
  notificationsOf,
  orderBody,
  orderRow,
  pendingProposalOf,
  placeOrder,
  reservationsOf,
  setUpOrderParties,
} from './helpers/orders.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';

const cleanup = createCleanup();
// Never run: these rows are referenced by orders or acknowledgements, which cannot be deleted.
const keep = createCleanup();

let world;
let listing;

const newOrder = (overrides = {}, listingId = listing.id) =>
  placeOrder(world.buyer, orderBody(listingId, world.buyerAddressId, overrides));

const accept = (user, orderId, versions = world.versions) =>
  act(user, orderId, 'accept', { policy_versions: versions });

const propose = (user, orderId, changes) =>
  act(user, orderId, 'propose-changes', { ...changes, policy_versions: world.versions });

// Account state is read from the database on every request (FR-2b), so a test can change it.
const withAccount = async (userId, changes, work) => {
  const [before] = await query('SELECT role, account_status FROM users WHERE id = $1', [userId]);
  await query(
    `UPDATE users SET role = coalesce($2, role), account_status = coalesce($3, account_status)
      WHERE id = $1`,
    [userId, changes.role ?? null, changes.account_status ?? null],
  );
  try {
    await work();
  } finally {
    await query('UPDATE users SET role = $2, account_status = $3 WHERE id = $1', [
      userId,
      before.role,
      before.account_status,
    ]);
  }
};

// The difference of two numeric texts, worked out in SQL.
const minus = async (a, b) => {
  const [row] = await query('SELECT ($1::numeric - $2::numeric)::numeric(14,3)::text AS v', [a, b]);
  return row.v;
};

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  listing = await world.liveListing({ available_quantity: '100' });
});

beforeEach(async () => {
  await resetRateLimits();
});

after(async () => {
  try {
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-20b accepting an order: who may', () => {
  it('is for the order’s own, active, verified farmer', async () => {
    const order = await newOrder();

    assert.equal(
      (await api().post(`/api/v1/orders/${order.id}/accept`).send({})).status,
      401,
    );
    assert.equal((await accept(world.buyer, order.id)).status, 403);

    const someoneElses = await accept(world.otherFarmer, order.id);
    assert.equal(someoneElses.status, 404);
    assert.equal(someoneElses.body.code, 'ORDER_NOT_FOUND');
    assert.equal((await accept(world.farmer, randomUUID())).status, 404);
    assert.equal((await accept(world.farmer, 'not-an-id')).status, 422);

    // FR-2e, decision 15: a suspended farmer may not accept.
    await withAccount(world.farmer.id, { account_status: 'suspended' }, async () => {
      const res = await accept(world.farmer, order.id);
      assert.equal(res.status, 403);
      assert.equal(res.body.code, 'ACCOUNT_SUSPENDED');
    });
    // FR-3h, decision 19: a withdrawn farmer may not take on a request.
    await withAccount(world.farmer.id, { role: 'general_user' }, async () => {
      assert.equal((await accept(world.farmer, order.id)).status, 403);
    });

    assert.equal((await orderRow(order.id)).order_status, 'requested');
  });

  it('requires the policy versions of this order (FR-22a)', async () => {
    const order = await newOrder();

    const missing = await act(world.farmer, order.id, 'accept', {});
    assert.equal(missing.status, 422);
    assert.deepEqual(fieldsIn(missing), [
      'policy_versions.adjustment',
      'policy_versions.cancellation',
      'policy_versions.settlement',
    ]);

    const outdated = await accept(world.farmer, order.id, {
      ...world.versions,
      cancellation: world.versions.cancellation + 1000,
    });
    assert.equal(outdated.status, 422);
    assert.equal(outdated.body.code, 'POLICY_VERSION_MISMATCH');
    assert.deepEqual(fieldsIn(outdated), ['policy_versions.cancellation']);
    assert.equal((await orderRow(order.id)).order_status, 'requested');
  });
});

describe('FR-20b, FR-20e accepting an order', () => {
  it('reserves the stock and starts the payment period from the snapshot', async () => {
    const order = await newOrder({ quantity: '20' });
    const stockBefore = await listingStock(listing.id);

    const res = await accept(world.farmer, order.id);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.order_status, 'awaiting_payment');
    assert.equal(res.body.payload.my_role, 'farmer');
    assert.ok(res.body.payload.payment_deadline_at.endsWith('Z'));

    // FR-38b: the period is the snapshot's copy of the setting.
    const [timing] = await query(
      `SELECT o.payment_deadline_at = o.confirmed_at + make_interval(
                hours => (s.settings_used #>> '{payment_period_hours,value}')::int) AS from_snapshot,
              o.accepted_by_farmer_at IS NOT NULL AS accepted
         FROM orders o JOIN order_snapshots s ON s.id = o.current_snapshot_id
        WHERE o.id = $1`,
      [order.id],
    );
    assert.deepEqual(timing, { from_snapshot: true, accepted: true });

    assert.equal(await listingStock(listing.id), await minus(stockBefore, '20'));
    const reservations = await reservationsOf(order.id);
    assert.equal(reservations.length, 1);
    assert.equal(reservations[0].status, 'active');
    assert.equal(reservations[0].quantity, '20.000');
    assert.equal(reservations[0].listing_id, listing.id);
    assert.equal(
      reservations[0].expires_at.toISOString(),
      (await orderRow(order.id)).payment_deadline_at.toISOString(),
    );
    assert.deepEqual(await movementsOf(order.id), [
      { delta: '-20.000', reason: 'reserve', actor_id: world.farmer.id },
    ]);

    const acks = await query(
      `SELECT policy_kind, policy_version FROM policy_acknowledgements
        WHERE user_id = $1 AND order_id = $2 ORDER BY policy_kind`,
      [world.farmer.id, order.id],
    );
    assert.deepEqual(acks, [
      { policy_kind: 'adjustment', policy_version: world.versions.adjustment },
      { policy_kind: 'cancellation', policy_version: world.versions.cancellation },
      { policy_kind: 'settlement', policy_version: world.versions.settlement },
    ]);

    const history = await historyOf(order.id);
    assert.deepEqual(history.at(-1), {
      from_value: 'requested',
      to_value: 'awaiting_payment',
      actor_type: 'user',
      actor_id: world.farmer.id,
      reason: null,
    });
    assert.equal((await notificationsOf(world.buyer.id, 'order.accepted', order.id)).length, 1);

    const again = await accept(world.farmer, order.id);
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'ORDER_NOT_AWAITING_RESPONSE');
  });

  it('refuses answers after the acceptance period (FR-20c)', async () => {
    const order = await newOrder();
    await query(
      `UPDATE orders SET acceptance_deadline_at = now() - interval '1 minute' WHERE id = $1`,
      [order.id],
    );
    for (const res of [
      await accept(world.farmer, order.id),
      await act(world.farmer, order.id, 'reject'),
      await propose(world.farmer, order.id, { unit_price: '40.00' }),
    ]) {
      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'ORDER_RESPONSE_PERIOD_ENDED');
    }
  });

  it('refuses a listing that was removed meanwhile', async () => {
    const removed = await world.liveListing({ available_quantity: '50' });
    const order = await newOrder({}, removed.id);
    await query(`UPDATE listings SET status = 'removed' WHERE id = $1`, [removed.id]);

    const res = await accept(world.farmer, order.id);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'LISTING_UNAVAILABLE');
    assert.equal((await orderRow(order.id)).order_status, 'requested');
    assert.deepEqual(await reservationsOf(order.id), []);
  });
});

describe('FR-20f reservation under parallel accepts', () => {
  it('gives the last stock to exactly one of two competing orders', async () => {
    const scarce = await world.liveListing({ available_quantity: '20' });
    const first = await newOrder({ quantity: '20' }, scarce.id);
    const second = await newOrder({ quantity: '20' }, scarce.id);

    const results = await Promise.all([
      accept(world.farmer, first.id),
      accept(world.farmer, second.id),
    ]);
    assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
    const loser = results.find((res) => res.status === 409);
    assert.equal(loser.body.code, 'STOCK_UNAVAILABLE');

    assert.equal(await listingStock(scarce.id), '0.000');
    const held = [...(await reservationsOf(first.id)), ...(await reservationsOf(second.id))];
    assert.equal(held.length, 1);
    const states = [(await orderRow(first.id)).order_status, (await orderRow(second.id)).order_status];
    assert.deepEqual(states.sort(), ['awaiting_payment', 'requested']);
  });

  it('accepts the same order once when it is accepted twice at once', async () => {
    const order = await newOrder({ quantity: '10' });
    const results = await Promise.all([
      accept(world.farmer, order.id),
      accept(world.farmer, order.id),
    ]);
    assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
    assert.equal((await reservationsOf(order.id)).length, 1);
    assert.equal((await movementsOf(order.id)).length, 1);
    const toPayment = (await historyOf(order.id)).filter((h) => h.to_value === 'awaiting_payment');
    assert.equal(toPayment.length, 1);
  });
});

describe('FR-20b rejecting an order', () => {
  it('is the order’s farmer’s, even after verification was withdrawn, with a masked reason', async () => {
    const order = await newOrder();

    // The buyer is not the farmer of this order, so for them there is nothing to reject.
    assert.equal((await act(world.buyer, order.id, 'reject')).status, 404);
    assert.equal((await act(world.otherFarmer, order.id, 'reject')).status, 404);
    const tooLong = await act(world.farmer, order.id, 'reject', { reason: 'x'.repeat(501) });
    assert.equal(tooLong.status, 422);
    assert.deepEqual(fieldsIn(tooLong), ['reason']);

    // FR-3h, decision 19; FR-14: a phone number in Bengali digits is hidden.
    await withAccount(world.farmer.id, { role: 'general_user' }, async () => {
      const res = await act(world.farmer, order.id, 'reject', {
        reason: 'test_ call me ০১৭১২৩৪৫৬৭৮',
      });
      assert.equal(res.status, 200);
      assert.equal(res.body.payload.order_status, 'rejected');
      assert.match(res.body.message, /hidden/);
    });

    const [last] = (await historyOf(order.id)).slice(-1);
    assert.equal(last.to_value, 'rejected');
    assert.doesNotMatch(last.reason, /০১৭১২৩৪৫৬৭৮/);
    assert.match(last.reason, /\[hidden\]/);
    const events = await query(
      `SELECT matched_kinds FROM masking_events
        WHERE user_id = $1 AND context = 'order_note' AND source_id = $2`,
      [world.farmer.id, order.id],
    );
    assert.deepEqual(events, [{ matched_kinds: ['phone'] }]);
    assert.equal((await notificationsOf(world.buyer.id, 'order.rejected', order.id)).length, 1);

    const again = await act(world.farmer, order.id, 'reject');
    assert.equal(again.status, 409);
  });

  it('is also open to a suspended farmer (decision 15)', async () => {
    const order = await newOrder();
    await withAccount(world.farmer.id, { account_status: 'suspended' }, async () => {
      assert.equal((await act(world.farmer, order.id, 'reject')).status, 200);
    });
  });
});

describe('FR-20b, FR-20d proposing changes', () => {
  it('checks the proposal', async () => {
    const order = await newOrder({ quantity: '20' });

    assert.equal((await propose(world.buyer, order.id, { unit_price: '40.00' })).status, 403);
    assert.equal((await propose(world.otherFarmer, order.id, { unit_price: '40.00' })).status, 404);

    const empty = await propose(world.farmer, order.id, {});
    assert.equal(empty.status, 422);

    const bad = await propose(world.farmer, order.id, {
      quantity: '0',
      unit_price: '-1',
      delivery_date: '2027-02-30',
    });
    assert.equal(bad.status, 422);
    assert.deepEqual(fieldsIn(bad), ['delivery_date', 'quantity', 'unit_price']);

    const noVersions = await act(world.farmer, order.id, 'propose-changes', { unit_price: '40.00' });
    assert.equal(noVersions.status, 422);

    const same = await propose(world.farmer, order.id, { quantity: '20', unit_price: '50' });
    assert.equal(same.status, 422);
    assert.equal(same.body.code, 'NO_CHANGES');

    const tooMuch = await propose(world.farmer, order.id, { quantity: '100000' });
    assert.equal(tooMuch.status, 422);
    assert.equal(tooMuch.body.code, 'QUANTITY_ABOVE_STOCK');

    // The listing is available from 2027-01-15 (FR-19c).
    const early = await propose(world.farmer, order.id, { delivery_date: '2027-01-10' });
    assert.equal(early.status, 422);
    assert.equal(early.body.code, 'DELIVERY_DATE_TOO_EARLY');

    assert.equal((await orderRow(order.id)).order_status, 'requested');
    assert.equal(await pendingProposalOf(order.id), null);
  });

  it('waits for the buyer without holding stock', async () => {
    const order = await newOrder({ quantity: '20' });
    const stockBefore = await listingStock(listing.id);

    const res = await propose(world.farmer, order.id, {
      quantity: '15',
      unit_price: '45.00',
      delivery_date: '2027-02-01', // the same as requested, so not part of the proposal
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.order_status, 'changes_proposed');
    const change = res.body.payload.pending_change;
    assert.equal(change.quantity, '15.000');
    assert.equal(change.unit_price, '45.00');
    assert.equal(change.delivery_date, null);

    const [timing] = await query(
      `SELECT p.deadline_at = p.created_at + make_interval(
                hours => (s.settings_used #>> '{change_confirm_period_hours,value}')::int)
                AS from_snapshot,
              o.change_confirm_deadline_at = p.deadline_at AS on_order
         FROM order_change_proposals p
         JOIN orders o ON o.id = p.order_id
         JOIN order_snapshots s ON s.id = o.current_snapshot_id
        WHERE p.id = $1`,
      [change.id],
    );
    assert.deepEqual(timing, { from_snapshot: true, on_order: true });

    assert.equal(await listingStock(listing.id), stockBefore);
    assert.deepEqual(await reservationsOf(order.id), []);
    const [ack] = await query(
      'SELECT count(*)::int AS n FROM policy_acknowledgements WHERE user_id = $1 AND order_id = $2',
      [world.farmer.id, order.id],
    );
    assert.equal(ack.n, 3);
    const [notice] = await notificationsOf(world.buyer.id, 'order.changes_proposed', order.id);
    assert.equal(notice.params.proposal_id, change.id);

    const again = await propose(world.farmer, order.id, { unit_price: '41.00' });
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'ORDER_NOT_AWAITING_RESPONSE');
    assert.equal((await accept(world.farmer, order.id)).status, 409);
  });
});

describe('FR-20d, FR-21a confirming or declining changes', () => {
  const proposed = async (changes, listingId = listing.id) => {
    const order = await newOrder({ quantity: '20' }, listingId);
    const res = await propose(world.farmer, order.id, changes);
    assert.equal(res.status, 200);
    return { order, proposalId: res.body.payload.pending_change.id };
  };

  it('is the order’s buyer’s, about the proposal they saw', async () => {
    const { order, proposalId } = await proposed({ unit_price: '45.00' });

    const asFarmer = await act(world.farmer, order.id, 'confirm-changes', { proposal_id: proposalId });
    assert.equal(asFarmer.status, 404);
    const asOther = await act(world.otherBuyer, order.id, 'confirm-changes', {
      proposal_id: proposalId,
    });
    assert.equal(asOther.status, 404);
    for (const action of ['confirm-changes', 'decline-changes']) {
      const missing = await act(world.buyer, order.id, action, {});
      assert.equal(missing.status, 422);
      assert.deepEqual(fieldsIn(missing), ['proposal_id']);
      const stale = await act(world.buyer, order.id, action, { proposal_id: randomUUID() });
      assert.equal(stale.status, 409);
      assert.equal(stale.body.code, 'CHANGE_PROPOSAL_MISMATCH');
    }
    assert.equal((await orderRow(order.id)).order_status, 'changes_proposed');
  });

  it('confirms into a new snapshot version and reserves the new quantity', async () => {
    const { order, proposalId } = await proposed({ quantity: '15', unit_price: '45.00' });
    const [first] = await query(
      'SELECT id, platform_charge, settings_used FROM order_snapshots WHERE order_id = $1',
      [order.id],
    );
    const stockBefore = await listingStock(listing.id);

    const res = await act(world.buyer, order.id, 'confirm-changes', { proposal_id: proposalId });
    assert.equal(res.status, 200);
    const payload = res.body.payload;
    assert.equal(payload.order_status, 'awaiting_payment');
    assert.equal(payload.snapshot_version, 2);
    assert.equal(payload.quantity, '15.000');
    assert.equal(payload.unit_price, '45.00');
    assert.equal(payload.subtotal, '675.00');
    assert.equal(payload.pending_change, null);

    // Charges come from version 1's own settings (FR-38b), worked out in SQL.
    const [expected] = await query(
      `SELECT (CASE $1::jsonb #>> '{platform_charge,value,mode}'
                 WHEN 'flat' THEN ($1::jsonb #>> '{platform_charge,value,amount}')::numeric
                 ELSE round(675.00 * ($1::jsonb #>> '{platform_charge,value,rate}')::numeric, 2)
               END)::numeric(14,2)::text AS charge`,
      [JSON.stringify(first.settings_used)],
    );
    assert.equal(payload.platform_charge, expected.charge);
    const [total] = await query('SELECT (675.00 + $1::numeric)::numeric(14,2)::text AS v', [
      expected.charge,
    ]);
    assert.equal(payload.total_payable, total.v);

    const versions = await query(
      'SELECT id, version, is_current, quantity_kg FROM order_snapshots WHERE order_id = $1 ORDER BY version',
      [order.id],
    );
    assert.deepEqual(
      versions.map(({ version, is_current }) => ({ version, is_current })),
      [
        { version: 1, is_current: false },
        { version: 2, is_current: true },
      ],
    );
    assert.equal(versions[1].quantity_kg, '15.000');
    assert.equal((await orderRow(order.id)).current_snapshot_id, versions[1].id);

    const [reservation] = await reservationsOf(order.id);
    assert.equal(reservation.quantity, '15.000');
    assert.equal(await listingStock(listing.id), await minus(stockBefore, '15'));

    const [proposal] = await query(
      'SELECT status, responded_at IS NOT NULL AS answered, created_at FROM order_change_proposals WHERE id = $1',
      [proposalId],
    );
    assert.equal(proposal.status, 'confirmed');
    assert.equal(proposal.answered, true);
    assert.equal(
      (await orderRow(order.id)).accepted_by_farmer_at.toISOString(),
      proposal.created_at.toISOString(),
    );
    assert.equal(
      (await notificationsOf(world.farmer.id, 'order.changes_confirmed', order.id)).length,
      1,
    );

    const again = await act(world.buyer, order.id, 'confirm-changes', { proposal_id: proposalId });
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'NO_PENDING_CHANGES');
  });

  it('leaves everything as it was when the stock ran out meanwhile (FR-20f)', async () => {
    const own = await world.liveListing({ available_quantity: '30' });
    const { order, proposalId } = await proposed({ quantity: '15' }, own.id);
    await query(`UPDATE listings SET available_quantity = 5 WHERE id = $1`, [own.id]);

    const res = await act(world.buyer, order.id, 'confirm-changes', { proposal_id: proposalId });
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'STOCK_UNAVAILABLE');

    const row = await orderRow(order.id);
    assert.equal(row.order_status, 'changes_proposed');
    assert.equal(row.snapshot_version, 1);
    assert.equal((await pendingProposalOf(order.id)).id, proposalId);
    assert.equal(await listingStock(own.id), '5.000');
    assert.deepEqual(await reservationsOf(order.id), []);
  });

  it('refuses an answer after the confirmation period', async () => {
    const { order, proposalId } = await proposed({ unit_price: '44.00' });
    await query(
      `UPDATE order_change_proposals SET deadline_at = now() - interval '1 minute' WHERE id = $1`,
      [proposalId],
    );
    for (const action of ['confirm-changes', 'decline-changes']) {
      const res = await act(world.buyer, order.id, action, { proposal_id: proposalId });
      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'CHANGE_PERIOD_ENDED');
    }
  });

  it('ends the order on a decline', async () => {
    const { order, proposalId } = await proposed({ unit_price: '30.00' });

    const res = await act(world.buyer, order.id, 'decline-changes', {
      proposal_id: proposalId,
      reason: 'test_ too low',
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.order_status, 'cancelled');
    assert.equal(res.body.payload.pending_change, null);

    const [proposal] = await query('SELECT status FROM order_change_proposals WHERE id = $1', [
      proposalId,
    ]);
    assert.equal(proposal.status, 'declined');
    assert.deepEqual((await historyOf(order.id)).at(-1), {
      from_value: 'changes_proposed',
      to_value: 'cancelled',
      actor_type: 'user',
      actor_id: world.buyer.id,
      reason: 'test_ too low',
    });
    assert.equal(
      (await notificationsOf(world.farmer.id, 'order.changes_declined', order.id)).length,
      1,
    );
  });
});
