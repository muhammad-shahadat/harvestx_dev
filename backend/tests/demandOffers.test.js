// FR-41c to FR-41i, FR-19b, FR-2e, FR-14c, FR-15c, FR-40g: offers on demand requests, and orders
// made from them (decision 12).
//
// Orders, their snapshots and their history are append-only or referenced by append-only rows, so
// the orders, listings, profiles, upazilas, demand rows and chats made here stay on the database,
// marked with the test prefix; the accounts are retired afterwards.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { auditOf, createRefusedCallers, fieldsIn } from './helpers/admin.js';
import { createAdmin, retireTestAccounts } from './helpers/staff.js';
import { createFarmer, createListing, listingBody } from './helpers/listings.js';
import { createBuyer, startChat } from './helpers/chat.js';
import { orderCount, setUpOrderParties } from './helpers/orders.js';
import {
  demandBody,
  dhakaDay,
  noticesOf,
  offerBody,
  offerRow,
  postDemand,
  removeUnorderedDemand,
  sendOffer,
} from './helpers/demand.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';

const cleanup = createCleanup();
// Never run: these rows are referenced by orders, which cannot be deleted.
const keep = createCleanup();
// Buyers whose demand rows are removed afterwards.
const buyers = [];

let parties;
let ids;
let farmer;
let otherFarmer;
let buyer;
let otherBuyer;
let moderator;
let listing;
let draftListing;

const demandOf = async (owner = buyer, overrides = {}) =>
  postDemand(owner, await demandBody(ids, parties.destination, overrides));

// A request of the buyer's with one offer from the farmer on it.
const offered = async (overrides = {}) => {
  const demand = await demandOf();
  const offer = await sendOffer(farmer, demand.id, await offerBody(ids, overrides));
  return { demand, offer };
};

const patch = (user, offerId, body) => as(user, 'patch', `/demand-offers/${offerId}`).send(body);
const withdraw = (user, offerId) => as(user, 'post', `/demand-offers/${offerId}/withdraw`);
const link = (user, offerId, listingId) =>
  as(user, 'put', `/demand-offers/${offerId}/listing`).send({ listing_id: listingId });
const draft = (user, offerId) => as(user, 'get', `/demand-offers/${offerId}/order-draft`);
const order = (user, body) => as(user, 'post', '/orders').send(body);

const offerOrder = (offerId, overrides = {}) => ({
  offer_id: offerId,
  address_id: parties.buyerAddressId,
  requested_delivery_date: '2027-02-01',
  ...overrides,
});

before(async () => {
  await retireTestAccounts();
  parties = await setUpOrderParties({ cleanup, keep });
  ({ ids, farmer, otherFarmer, buyer, otherBuyer } = parties);
  moderator = await createAdmin(['listing_moderation']);
  buyers.push(buyer.id, otherBuyer.id);
  listing = await parties.liveListing({ available_quantity: '1000' });
  draftListing = await createListing(farmer, listingBody(ids, parties.origin));
});

beforeEach(async () => {
  await resetRateLimits();
});

after(async () => {
  try {
    await removeUnorderedDemand(buyers);
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-41c, FR-2e making an offer', () => {
  it('needs a login and an active, verified farmer', async () => {
    const demand = await demandOf();
    const body = await offerBody(ids);
    const path = `/demand-requests/${demand.id}/offers`;
    assert.equal((await api().post(`/api/v1${path}`).send(body)).status, 401);
    const suspended = await createFarmer(parties.origin, { status: 'suspended' });
    for (const [user, code] of [
      [buyer, 'FORBIDDEN'],
      [suspended, 'ACCOUNT_SUSPENDED'],
    ]) {
      const res = await as(user, 'post', path).send(body);
      assert.equal(res.status, 403);
      assert.equal(res.body.code, code);
    }
  });

  it('checks the body, the date and the request', async () => {
    const demand = await demandOf();
    const path = `/demand-requests/${demand.id}/offers`;
    const empty = await as(farmer, 'post', path).send({});
    assert.equal(empty.status, 422);
    assert.deepEqual(fieldsIn(empty), ['available_on', 'price_per_unit', 'quantity', 'unit_id']);
    const past = await as(farmer, 'post', path).send(
      await offerBody(ids, { available_on: await dhakaDay(-1) }),
    );
    assert.equal(past.status, 422);
    assert.deepEqual(fieldsIn(past), ['available_on']);
    const missing = await as(farmer, 'post', `/demand-requests/${randomUUID()}/offers`).send(
      await offerBody(ids),
    );
    assert.equal(missing.status, 404);
  });

  it('links only the farmer\'s own approved listing of the same crop', async () => {
    const demand = await demandOf();
    const path = `/demand-requests/${demand.id}/offers`;
    const others = await parties.liveListing({}, otherFarmer);
    const wrongCrop = await parties.liveListing({ crop_id: ids.other_crop_id });
    for (const [listingId, status, code] of [
      [others.id, 404, 'LISTING_NOT_FOUND'],
      [draftListing.id, 422, 'LISTING_NOT_APPROVED'],
      [wrongCrop.id, 422, 'LISTING_CROP_MISMATCH'],
    ]) {
      const res = await as(farmer, 'post', path).send(
        await offerBody(ids, { listing_id: listingId }),
      );
      assert.equal(res.status, status, code);
      assert.equal(res.body.code, code);
    }
    const offer = await sendOffer(
      farmer,
      demand.id,
      await offerBody(ids, { listing_id: listing.id }),
    );
    assert.equal(offer.listing.id, listing.id);
    assert.equal(offer.status, 'active');
  });

  it('masks the note and tells the buyer (FR-41h)', async () => {
    const demand = await demandOf();
    const res = await as(farmer, 'post', `/demand-requests/${demand.id}/offers`).send(
      await offerBody(ids, { note: 'test mail me@example.com' }),
    );
    assert.equal(res.status, 201);
    assert.match(res.body.message, /hidden/);
    const { id } = res.body.payload;
    assert.equal((await offerRow(id)).note, 'test mail [hidden]');
    const events = await query(
      'SELECT context FROM masking_events WHERE user_id = $1 AND source_id = $2',
      [farmer.id, id],
    );
    assert.deepEqual(events, [{ context: 'offer' }]);
    assert.equal((await noticesOf(buyer.id, 'demand_offer.received', id)).length, 1);
  });

  it('allows one live offer per farmer per request, also in parallel', async () => {
    const demand = await demandOf();
    const body = await offerBody(ids);
    const results = await Promise.all(
      [1, 2, 3].map(() => as(farmer, 'post', `/demand-requests/${demand.id}/offers`).send(body)),
    );
    assert.deepEqual(results.map((res) => res.status).sort(), [201, 409, 409]);
    assert.ok(
      results.filter((res) => res.status === 409)
        .every((res) => res.body.code === 'OFFER_ALREADY_EXISTS'),
    );
    const first = results.find((res) => res.status === 201).body.payload;

    // A locked offer is still the live one; a withdrawn one makes room.
    await startChat(buyer, { offer_id: first.id });
    const whileLocked = await as(farmer, 'post', `/demand-requests/${demand.id}/offers`).send(body);
    assert.equal(whileLocked.status, 409);
    const second = await sendOffer(otherFarmer, demand.id, body);
    assert.equal((await withdraw(otherFarmer, second.id)).status, 200);
    await sendOffer(otherFarmer, demand.id, body);
    const [row] = await query(
      `SELECT count(*)::int AS live FROM demand_offers
        WHERE demand_id = $1 AND status IN ('active', 'locked')`,
      [demand.id],
    );
    assert.equal(row.live, 2);
  });

  it('is refused across a block (FR-15c)', async () => {
    const blocker = await createBuyer(keep, parties.destination);
    buyers.push(blocker.id);
    const demand = await demandOf(blocker);
    await query('INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)', [
      blocker.id,
      farmer.id,
    ]);
    const res = await as(farmer, 'post', `/demand-requests/${demand.id}/offers`).send(
      await offerBody(ids),
    );
    await query('DELETE FROM user_blocks WHERE blocker_id = $1', [blocker.id]);
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'OFFER_BLOCKED');
  });
});

describe('FR-41d, FR-41f, FR-40g who sees an offer', () => {
  it('is the posting buyer and the offering farmer only', async () => {
    const { demand, offer } = await offered();
    for (const user of [buyer, farmer]) {
      const res = await as(user, 'get', `/demand-offers/${offer.id}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.payload.demand.id, demand.id);
      assert.doesNotMatch(JSON.stringify(res.body), /mobile|email|01700000000/);
    }
    for (const user of [otherFarmer, otherBuyer, moderator]) {
      const res = await as(user, 'get', `/demand-offers/${offer.id}`);
      assert.equal(res.status, 404);
      assert.equal(res.body.code, 'OFFER_NOT_FOUND');
    }
  });

  it('hides a request\'s offers from other farmers and buyers', async () => {
    const { demand, offer } = await offered();
    const rival = await sendOffer(otherFarmer, demand.id, await offerBody(ids));
    const path = `/demand-requests/${demand.id}/offers`;

    const res = await as(buyer, 'get', path);
    assert.equal(res.status, 200);
    assert.deepEqual(
      res.body.payload.items.map((item) => item.id).sort(),
      [offer.id, rival.id].sort(),
    );
    assert.equal(res.body.payload.items.find((i) => i.id === offer.id).farmer.id, farmer.id);

    assert.equal((await as(otherFarmer, 'get', path)).status, 403);
    assert.equal((await as(otherBuyer, 'get', path)).status, 404);

    // Neither the farmer's own list nor the request itself shows the rival's offer.
    const own = await as(otherFarmer, 'get', '/farmers/me/demand-offers?limit=100');
    assert.equal(own.status, 200);
    const listed = own.body.payload.items.map((item) => item.id);
    assert.ok(listed.includes(rival.id));
    assert.ok(!listed.includes(offer.id));
    const request = await as(otherFarmer, 'get', `/demand-requests/${demand.id}`);
    assert.ok(!JSON.stringify(request.body).includes(offer.id));
    assert.equal((await as(buyer, 'get', '/farmers/me/demand-offers')).status, 403);
  });
});

describe('FR-41c editing and withdrawing', () => {
  it('lets only the offering farmer edit, while active', async () => {
    const { offer } = await offered({ listing_id: listing.id });
    assert.equal((await patch(otherFarmer, offer.id, { quantity: '1' })).status, 404);
    assert.equal((await patch(buyer, offer.id, { quantity: '1' })).status, 403);
    assert.equal((await patch(farmer, offer.id, {})).status, 422);
    const bad = await patch(farmer, offer.id, { quantity: null, price_per_unit: '-1' });
    assert.deepEqual(fieldsIn(bad), ['price_per_unit', 'quantity']);

    const res = await patch(farmer, offer.id, { price_per_unit: '44', listing_id: null });
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.price_per_unit, '44.00');
    assert.equal(res.body.payload.quantity, '200.000');
    assert.equal(res.body.payload.listing_id, null);
    assert.equal(res.body.payload.note, 'test_offer');
    assert.equal((await noticesOf(buyer.id, 'demand_offer.updated', offer.id)).length, 1);
  });

  it('refuses to edit or withdraw a locked offer', async () => {
    const { offer } = await offered();
    await startChat(buyer, { offer_id: offer.id });
    for (const res of [
      await patch(farmer, offer.id, { price_per_unit: '99' }),
      await withdraw(farmer, offer.id),
    ]) {
      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'OFFER_LOCKED');
    }
    const row = await offerRow(offer.id);
    assert.equal(row.status, 'locked');
    assert.equal(row.price_per_unit, '42.50');
  });

  it('withdraws once, by its farmer only', async () => {
    const { offer } = await offered();
    for (const user of [otherFarmer, buyer]) {
      assert.equal((await withdraw(user, offer.id)).status, 404);
    }
    const res = await withdraw(farmer, offer.id);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.status, 'withdrawn');
    assert.equal((await noticesOf(buyer.id, 'demand_offer.withdrawn', offer.id)).length, 1);
    assert.equal((await withdraw(farmer, offer.id)).body.code, 'OFFER_NOT_ACTIVE');
    assert.equal((await patch(farmer, offer.id, { quantity: '5' })).status, 409);
    assert.equal((await order(buyer, offerOrder(offer.id))).status, 404);
  });

  it('lets either the withdrawal or the buyer\'s chat win a race, never both', async () => {
    const { offer } = await offered();
    const [chat, gone] = await Promise.all([
      as(buyer, 'post', '/conversations').send({ offer_id: offer.id }),
      withdraw(farmer, offer.id),
    ]);
    const { status } = await offerRow(offer.id);
    if (status === 'locked') {
      assert.equal(chat.status, 201);
      assert.equal(gone.status, 409);
    } else {
      assert.equal(status, 'withdrawn');
      assert.equal(chat.status, 404);
      assert.equal(gone.status, 200);
    }
  });
});

describe('FR-19b, FR-41e linking a listing to a locked offer', () => {
  it('is for its farmer, once, while locked and unlinked', async () => {
    const { demand, offer } = await offered();
    assert.equal((await link(farmer, offer.id, listing.id)).body.code, 'OFFER_NOT_LOCKED');
    await startChat(buyer, { offer_id: offer.id });
    const none = await draft(buyer, offer.id);
    assert.equal(none.status, 409);
    assert.equal(none.body.code, 'OFFER_LISTING_REQUIRED');
    const early = await order(buyer, offerOrder(offer.id));
    assert.equal(early.status, 409);
    assert.equal(early.body.code, 'OFFER_LISTING_REQUIRED');

    assert.equal((await link(otherFarmer, offer.id, listing.id)).status, 404);
    assert.equal((await link(buyer, offer.id, listing.id)).status, 403);
    assert.equal((await link(farmer, offer.id, 'nope')).status, 422);
    assert.equal((await link(farmer, offer.id, draftListing.id)).body.code, 'LISTING_NOT_APPROVED');

    // Closing the request does not stop the chat from reaching an order (FR-41g).
    await as(buyer, 'post', `/demand-requests/${demand.id}/close`);
    const res = await link(farmer, offer.id, listing.id);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.listing_id, listing.id);
    assert.equal(res.body.payload.status, 'locked');
    assert.equal((await noticesOf(buyer.id, 'demand_offer.listing_linked', offer.id)).length, 1);
    const again = await link(farmer, offer.id, listing.id);
    assert.equal(again.body.code, 'OFFER_LISTING_ALREADY_LINKED');
    assert.equal((await order(buyer, offerOrder(offer.id, { quantity: '20' }))).status, 201);
  });
});

describe('FR-19b, FR-41e, decision 12 ordering from an offer', () => {
  it('converts an offer in another unit through kg, in SQL', async () => {
    // The listing is per kg; the offer is 5 maund (37.3242 kg) at 1600 per maund.
    const { offer } = await offered({
      listing_id: listing.id,
      unit_id: ids.other_unit_id,
      quantity: '5',
      price_per_unit: '1600',
    });
    const res = await draft(buyer, offer.id);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.unit_code, 'kg');
    assert.equal(res.body.payload.quantity, '186.621');
    assert.equal(res.body.payload.proposed_price, '42.87');
    assert.equal(res.body.payload.offer.unit_code, 'maund');
    assert.equal(res.body.payload.offer.quantity, '5.000');
    // Reading the draft changes nothing.
    assert.equal((await offerRow(offer.id)).status, 'active');
    for (const user of [farmer, otherFarmer, otherBuyer]) {
      assert.equal((await draft(user, offer.id)).status, 404);
    }

    const placed = await order(buyer, offerOrder(offer.id));
    assert.equal(placed.status, 201);
    assert.equal(placed.body.payload.unit_code, 'kg');
    assert.equal(placed.body.payload.quantity, '186.621');
    assert.equal(placed.body.payload.unit_price, '42.87');
    const [sums] = await query('SELECT round(186.621 * 42.87, 2)::text AS subtotal');
    assert.equal(placed.body.payload.subtotal, sums.subtotal);
  });

  it('marks the offer, and each order is separate', async () => {
    const { offer } = await offered({ listing_id: listing.id });
    const res = await order(buyer, offerOrder(offer.id));
    assert.equal(res.status, 201);
    const placed = res.body.payload;
    assert.equal(placed.source, 'offer');
    assert.equal(placed.offer_id, offer.id);
    assert.equal(placed.conversation_id, null);
    assert.equal(placed.listing_id, listing.id);
    assert.equal(placed.quantity, '200.000');
    // The offered price, not the listing's asking price of 50.
    assert.equal(placed.unit_price, '42.50');
    const first = await offerRow(offer.id);
    assert.equal(first.status, 'locked');
    assert.ok(first.locked_at);
    assert.equal((await withdraw(farmer, offer.id)).body.code, 'OFFER_LOCKED');

    const second = await order(
      buyer,
      offerOrder(offer.id, { listing_id: listing.id, quantity: '20', proposed_price: '40' }),
    );
    assert.equal(second.status, 201);
    assert.equal(second.body.payload.quantity, '20.000');
    assert.equal(second.body.payload.unit_price, '40.00');
    assert.notEqual(second.body.payload.id, placed.id);
    assert.deepEqual((await offerRow(offer.id)).locked_at, first.locked_at);
  });

  it('refuses another buyer\'s offer, a wrong listing and two sources', async () => {
    const { offer } = await offered({ listing_id: listing.id });
    const count = await orderCount(otherBuyer.id);
    const [address] = await query('SELECT id FROM addresses WHERE user_id = $1', [otherBuyer.id]);
    const stranger = await order(otherBuyer, offerOrder(offer.id, { address_id: address.id }));
    assert.equal(stranger.status, 404);
    assert.equal(stranger.body.code, 'OFFER_NOT_FOUND');
    assert.equal(await orderCount(otherBuyer.id), count);
    assert.equal((await order(farmer, offerOrder(offer.id))).status, 403);

    const second = await parties.liveListing();
    const mismatch = await order(buyer, offerOrder(offer.id, { listing_id: second.id }));
    assert.equal(mismatch.status, 422);
    assert.equal(mismatch.body.code, 'OFFER_LISTING_MISMATCH');
    const both = await order(buyer, offerOrder(offer.id, { conversation_id: randomUUID() }));
    assert.deepEqual(fieldsIn(both), ['offer_id']);
    const neither = await order(buyer, offerOrder(null));
    assert.deepEqual(fieldsIn(neither), ['listing_id', 'quantity']);
    const badId = await order(buyer, offerOrder('nope'));
    assert.deepEqual(fieldsIn(badId), ['offer_id']);
    // A failed order leaves the offer as it was.
    const tooMuch = await order(buyer, offerOrder(offer.id, { quantity: '5000' }));
    assert.equal(tooMuch.body.code, 'QUANTITY_ABOVE_STOCK');
    assert.equal((await offerRow(offer.id)).status, 'active');
  });

  it('records the offer on an order made from its chat', async () => {
    const { offer } = await offered({ listing_id: listing.id });
    const chat = await startChat(buyer, { offer_id: offer.id });
    const res = await order(buyer, {
      ...offerOrder(null),
      listing_id: listing.id,
      conversation_id: chat.id,
      quantity: '20',
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.payload.source, 'chat');
    assert.equal(res.body.payload.offer_id, offer.id);
    assert.equal((await offerRow(offer.id)).status, 'locked');
  });
});

describe('FR-41i removing an offer', () => {
  it('is for moderators, with an audit entry; nothing can be ordered from it', async () => {
    const { offer } = await offered({ listing_id: listing.id });
    const chat = await startChat(buyer, { offer_id: offer.id });
    const path = `/admin/demand-offers/${offer.id}/remove`;
    for (const user of await createRefusedCallers(cleanup, 'listing_moderation')) {
      assert.equal((await as(user, 'post', path).send({ reason: 'test_reason' })).status, 403);
    }
    assert.equal((await as(moderator, 'post', path).send({})).status, 422);

    const res = await as(moderator, 'post', path).send({ reason: 'test_abuse' });
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.status, 'removed');
    const [audit] = await auditOf('demand_offer', offer.id);
    assert.equal(audit.action, 'demand_offer.remove');
    assert.deepEqual(audit.old_values, { status: 'locked' });
    assert.equal((await noticesOf(farmer.id, 'demand_offer.removed', offer.id)).length, 1);

    assert.equal((await as(buyer, 'get', `/demand-offers/${offer.id}`)).status, 404);
    assert.equal((await as(farmer, 'get', `/demand-offers/${offer.id}`)).status, 200);
    assert.equal((await order(buyer, offerOrder(offer.id))).status, 404);
    const viaChat = await order(buyer, {
      ...offerOrder(null),
      listing_id: listing.id,
      conversation_id: chat.id,
      quantity: '20',
    });
    assert.equal(viaChat.status, 404);
    assert.equal((await as(buyer, 'get', `/conversations/${chat.id}/order-draft`)).status, 404);
    const again = await as(moderator, 'post', path).send({ reason: 'test_abuse' });
    assert.equal(again.body.code, 'OFFER_ALREADY_REMOVED');
  });
});
