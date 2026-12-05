// FR-19, FR-20a, FR-21a-c, FR-22a, FR-26a, FR-26b, FR-14c, FR-40g, FR-3h: the delivery check,
// placing an order, and reading it as buyer or farmer.
//
// Orders, their snapshots and their history are append-only or referenced by append-only rows, so
// the orders, listings, buyer and farmer profiles, upazilas and chats made here stay on the
// database, marked with the test prefix; the accounts are retired afterwards. Policy texts,
// service areas, routes and spare addresses are deleted.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as, createUpazila } from './helpers/data.js';
import { fieldsIn } from './helpers/admin.js';
import { createAccount, retireTestAccounts } from './helpers/staff.js';
import { createFarmer, createListing, listingBody, makeLive, seedIds } from './helpers/listings.js';
import { createBuyer, startChat } from './helpers/chat.js';
import {
  addressOf,
  coverRoute,
  freeDistrictPair,
  hasPublishedPolicies,
  orderBody,
  orderCount,
  placeOrder,
  publishTestPolicies,
  setServiceArea,
} from './helpers/orders.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';

const cleanup = createCleanup();
// Never run: these rows are referenced by orders, which cannot be deleted.
const keep = createCleanup();

let ids;
let pair;
let origin;
let destination;
let farmer;
let listing;
let draftListing;
let buyer;
let buyerAddressId;
let otherBuyer;
let otherAddressId;
let policies;

const liveListing = async (owner, overrides) => {
  const created = await createListing(owner, listingBody(ids, origin, overrides));
  await makeLive(created.id);
  return created;
};

// A spare delivery address of the buyer's, in any upazila; nothing refers to it, so it is deleted.
const addressIn = async (user, upazila, purpose = 'both') => {
  const [row] = await query(
    `INSERT INTO addresses (user_id, district_id, upazila_id, address_line, purpose)
     VALUES ($1, $2, $3, 'test_spare road', $4) RETURNING id`,
    [user.id, upazila.district_id, upazila.id, purpose],
  );
  cleanup.track('addresses', 'id', row.id);
  return row.id;
};

const check = (user, listingId, addressId) =>
  as(user, 'get', `/listings/${listingId}/delivery-check?address_id=${addressId}`);

// What the order should cost, worked out in SQL from the current settings.
const expectedAmounts = async (quantity, price) => {
  const [row] = await query(
    `WITH pc AS (SELECT value FROM current_business_settings WHERE key = 'platform_charge'),
          s  AS (SELECT round($1::numeric * $2::numeric, 2) AS subtotal)
     SELECT s.subtotal::numeric(14,2)::text AS subtotal,
            c.charge::numeric(14,2)::text AS platform_charge,
            (s.subtotal + c.charge)::numeric(14,2)::text AS total_payable
       FROM s, pc,
            LATERAL (SELECT CASE pc.value ->> 'mode'
                              WHEN 'flat' THEN (pc.value ->> 'amount')::numeric
                              ELSE round(s.subtotal * (pc.value ->> 'rate')::numeric, 2)
                            END AS charge) c`,
    [quantity, price],
  );
  return row;
};

before(async () => {
  await retireTestAccounts();
  ids = await seedIds();
  pair = await freeDistrictPair();
  origin = await createUpazila(keep, pair.origin);
  destination = await createUpazila(keep, pair.destination);
  farmer = await createFarmer(origin);
  listing = await liveListing(farmer, { asking_price: '50.00' });
  draftListing = await createListing(farmer, listingBody(ids, origin, { asking_price: '50.00' }));
  buyer = await createBuyer(keep, destination);
  buyerAddressId = await addressOf(buyer.id);
  otherBuyer = await createBuyer(keep, destination);
  otherAddressId = await addressOf(otherBuyer.id);
  await coverRoute(cleanup, origin, destination, { base_fee: '120.00' });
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

describe('FR-26a, FR-26b delivery check', () => {
  it('is for buyers, about their own address and a live listing', async () => {
    assert.equal(
      (await api().get(`/api/v1/listings/${listing.id}/delivery-check?address_id=${buyerAddressId}`))
        .status,
      401,
    );
    const refused = await check(farmer, listing.id, buyerAddressId);
    assert.equal(refused.status, 403);

    const missingAddress = await as(buyer, 'get', `/listings/${listing.id}/delivery-check`);
    assert.equal(missingAddress.status, 422);
    assert.deepEqual(fieldsIn(missingAddress), ['address_id']);

    const someoneElses = await check(buyer, listing.id, otherAddressId);
    assert.equal(someoneElses.status, 404);
    assert.equal(someoneElses.body.code, 'ADDRESS_NOT_FOUND');

    for (const listingId of [draftListing.id, randomUUID()]) {
      const res = await check(buyer, listingId, buyerAddressId);
      assert.equal(res.status, 404);
      assert.equal(res.body.code, 'LISTING_NOT_FOUND');
    }
  });

  it('says yes for a covered place on an active route, with the fee guide', async () => {
    const res = await check(buyer, listing.id, buyerAddressId);
    assert.equal(res.status, 200);
    const payload = res.body.payload;
    assert.equal(payload.supported, true);
    assert.deepEqual(payload.reasons, []);
    assert.equal(payload.delivery_fee_guide, '120.00');
    assert.equal(payload.origin.upazila_id, origin.id);
    assert.equal(payload.destination.upazila_id, destination.id);
  });

  it('names each reason it cannot deliver', async () => {
    // Same district as the buyer, but nobody covers this upazila.
    const uncovered = await addressIn(buyer, await createUpazila(keep, pair.destination));
    assert.deepEqual((await check(buyer, listing.id, uncovered)).body.payload.reasons, [
      'DELIVERY_AREA_NOT_COVERED',
    ]);

    // Covered, but there is no route from the farmer's district to itself.
    const local = await createUpazila(keep, pair.origin);
    await setServiceArea(cleanup, local);
    const localAddress = await addressIn(buyer, local);
    const noRoute = (await check(buyer, listing.id, localAddress)).body.payload;
    assert.equal(noRoute.supported, false);
    assert.deepEqual(noRoute.reasons, ['ROUTE_NOT_SUPPORTED']);
    assert.equal(noRoute.delivery_fee_guide, null);

    // Pickup switched off where the farmer is.
    await setServiceArea(cleanup, origin, { supports_pickup: false });
    try {
      assert.deepEqual((await check(buyer, listing.id, buyerAddressId)).body.payload.reasons, [
        'PICKUP_AREA_NOT_COVERED',
      ]);
    } finally {
      await setServiceArea(cleanup, origin);
    }
  });

  it('lets an upazila row switch off one upazila of a covered district', async () => {
    const place = await createUpazila(keep, pair.destination);
    const addressId = await addressIn(buyer, place);
    const [district] = await query(
      `INSERT INTO service_areas (district_id, upazila_id) VALUES ($1, NULL) RETURNING id`,
      [pair.destination],
    );
    try {
      assert.equal((await check(buyer, listing.id, addressId)).body.payload.supported, true);
      await setServiceArea(cleanup, place, { is_active: false });
      assert.deepEqual((await check(buyer, listing.id, addressId)).body.payload.reasons, [
        'DELIVERY_AREA_NOT_COVERED',
      ]);
    } finally {
      await query('DELETE FROM service_areas WHERE id = $1', [district.id]);
    }
  });
});

describe('FR-22a orders before the policies are published', () => {
  it('refuses an order until every policy exists', async (t) => {
    if (await hasPublishedPolicies()) {
      t.skip('the shared database already has published policies');
      return;
    }
    const res = await as(buyer, 'post', '/orders').send(orderBody(listing.id, buyerAddressId));
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'POLICIES_NOT_PUBLISHED');
    assert.equal(await orderCount(buyer.id), 0);
  });
});

describe('FR-19, FR-20a, FR-26b placing an order: refusals', () => {
  before(async () => {
    policies = await publishTestPolicies(cleanup);
  });

  it('refuses everyone but an active, approved buyer (FR-19a, FR-4d, FR-2e)', async () => {
    const body = orderBody(listing.id, buyerAddressId);
    assert.equal((await api().post('/api/v1/orders').send(body)).status, 401);
    const cases = [
      [await createAccount(), 'FORBIDDEN'],
      [farmer, 'FORBIDDEN'],
      [await createBuyer(keep, destination, { status: 'suspended' }), 'ACCOUNT_SUSPENDED'],
      [await createAccount({ role: 'buyer' }), 'BUYER_PROFILE_REQUIRED'],
    ];
    for (const [user, code] of cases) {
      const res = await as(user, 'post', '/orders').send(body);
      assert.equal(res.status, 403, code);
      assert.equal(res.body.code, code);
    }
  });

  it('checks the body', async () => {
    const empty = await as(buyer, 'post', '/orders').send({});
    assert.equal(empty.status, 422);
    assert.deepEqual(fieldsIn(empty), [
      'address_id',
      'listing_id',
      'quantity',
      'requested_delivery_date',
    ]);

    const bad = await as(buyer, 'post', '/orders').send({
      ...orderBody(listing.id, buyerAddressId),
      quantity: 20,
      proposed_price: '0',
      requested_delivery_date: '2027-02-30',
      note: 'x'.repeat(1001),
      conversation_id: 'not-a-uuid',
    });
    assert.deepEqual(fieldsIn(bad), [
      'conversation_id',
      'note',
      'proposed_price',
      'quantity',
      'requested_delivery_date',
    ]);
    for (const quantity of ['-1', '1.2345', '0']) {
      const res = await as(buyer, 'post', '/orders').send(
        orderBody(listing.id, buyerAddressId, { quantity }),
      );
      assert.deepEqual(fieldsIn(res), ['quantity'], quantity);
    }
    assert.equal(await orderCount(buyer.id), 0);
  });

  it('answers 404 for a listing that is not live and for an address that is not the buyer’s', async () => {
    for (const listingId of [draftListing.id, randomUUID()]) {
      const res = await as(buyer, 'post', '/orders').send(orderBody(listingId, buyerAddressId));
      assert.equal(res.status, 404);
      assert.equal(res.body.code, 'LISTING_NOT_FOUND');
    }
    const res = await as(buyer, 'post', '/orders').send(orderBody(listing.id, otherAddressId));
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'ADDRESS_NOT_FOUND');

    const pickupOnly = await addressIn(buyer, destination, 'pickup');
    const pickup = await as(buyer, 'post', '/orders').send(orderBody(listing.id, pickupOnly));
    assert.equal(pickup.status, 422);
    assert.equal(pickup.body.code, 'ADDRESS_NOT_FOR_DELIVERY');
  });

  it('checks quantity against the minimum and the stock (FR-20a)', async () => {
    const cases = [
      ['9.999', 'QUANTITY_BELOW_MINIMUM'],
      ['100.001', 'QUANTITY_ABOVE_STOCK'],
    ];
    for (const [quantity, code] of cases) {
      const res = await as(buyer, 'post', '/orders').send(
        orderBody(listing.id, buyerAddressId, { quantity }),
      );
      assert.equal(res.status, 422, quantity);
      assert.equal(res.body.code, code);
      assert.deepEqual(fieldsIn(res), ['quantity']);
    }
  });

  it('needs a price when the listing has none, and a date that is not too early (FR-19c, FR-19d)', async () => {
    const unpriced = await liveListing(farmer);
    const noPrice = await as(buyer, 'post', '/orders').send(orderBody(unpriced.id, buyerAddressId));
    assert.equal(noPrice.status, 422);
    assert.equal(noPrice.body.code, 'PROPOSED_PRICE_REQUIRED');

    // Before today in Dhaka, and before the crop is available (2027-01-15).
    for (const date of ['2026-01-01', '2027-01-14']) {
      const res = await as(buyer, 'post', '/orders').send(
        orderBody(listing.id, buyerAddressId, { requested_delivery_date: date }),
      );
      assert.equal(res.status, 422, date);
      assert.equal(res.body.code, 'DELIVERY_DATE_TOO_EARLY');
    }
    assert.equal(await orderCount(buyer.id), 0);
  });

  it('refuses an unsupported route and writes nothing (FR-26b)', async () => {
    const local = await createUpazila(keep, pair.origin);
    await setServiceArea(cleanup, local);
    const addressId = await addressIn(buyer, local);
    const res = await as(buyer, 'post', '/orders').send(orderBody(listing.id, addressId));
    assert.equal(res.status, 422);
    assert.equal(res.body.code, 'ROUTE_NOT_SUPPORTED');
    assert.deepEqual(fieldsIn(res), ['address_id']);
    assert.equal(await orderCount(buyer.id), 0);
  });
});

describe('FR-19, FR-21a placing an order', () => {
  it('computes every amount itself and ignores the client’s (FR-19c, FR-21a, FR-38b)', async () => {
    const res = await as(buyer, 'post', '/orders').send({
      ...orderBody(listing.id, buyerAddressId, { quantity: '12.5', proposed_price: '55.25' }),
      unit_price: '1.00',
      subtotal: '1.00',
      platform_charge: '0.00',
      delivery_charge: '0.00',
      discount: '999.00',
      total_payable: '1.00',
      commission_rate: '0',
      order_status: 'confirmed',
      farmer_id: buyer.id,
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.message, 'Order requested');
    const order = res.body.payload;
    const expected = await expectedAmounts('12.5', '55.25');

    assert.match(order.order_number, /^HX-\d{4}-\d{6}$/);
    assert.equal(order.my_role, 'buyer');
    assert.equal(order.source, 'listing');
    assert.equal(order.order_status, 'requested');
    assert.equal(order.payment_status, 'unpaid');
    assert.equal(order.delivery_status, 'not_scheduled');
    assert.equal(order.acceptance_status, 'not_applicable');
    assert.equal(order.quantity, '12.500');
    assert.equal(order.unit_price, '55.25');
    assert.equal(order.subtotal, '690.63');
    assert.equal(order.subtotal, expected.subtotal);
    assert.equal(order.platform_charge, expected.platform_charge);
    assert.equal(order.total_payable, expected.total_payable);
    assert.equal(order.delivery_charge, null);
    assert.equal(order.discount, '0.00');
    assert.equal(order.unit_code, 'kg');
    assert.equal(order.counterpart.id, farmer.id);
    assert.equal(order.delivery_address.address_id, buyerAddressId);
    assert.equal(order.delivery_address.address_line, 'test_road');
    assert.equal(order.delivery_plan, null);
    assert.equal(order.pending_change, null);
    assert.deepEqual(order.policy_versions, {
      cancellation: policies.cancellation.version,
      adjustment: policies.adjustment.version,
      settlement: policies.settlement.version,
    });

    // FR-38b: the settings in force are copied, and the deadline uses that copy.
    const [row] = await query(
      `SELECT o.farmer_id, o.buyer_note,
              s.settings_used -> 'acceptance_period_hours' ->> 'version' AS used_version,
              c.version::text AS current_version,
              o.acceptance_deadline_at = o.created_at + make_interval(hours => (c.value #>> '{}')::int)
                AS deadline_ok,
              (SELECT count(*)::int FROM jsonb_object_keys(s.settings_used)) AS keys
         FROM orders o
         JOIN order_snapshots s ON s.id = o.current_snapshot_id
         JOIN current_business_settings c ON c.key = 'acceptance_period_hours'
        WHERE o.id = $1`,
      [order.id],
    );
    assert.equal(row.farmer_id, farmer.id);
    assert.equal(row.buyer_note, null);
    assert.equal(row.used_version, row.current_version);
    assert.equal(row.deadline_ok, true);
    assert.equal(row.keys, 10);
  });

  it('uses the asking price by default, records history, and tells the farmer (FR-19d, FR-21c)', async () => {
    const order = await placeOrder(buyer, orderBody(listing.id, buyerAddressId));
    assert.equal(order.unit_price, '50.00');
    assert.equal(order.subtotal, '1000.00');

    const history = await query(
      `SELECT status_kind, from_value, to_value, actor_type, actor_id
         FROM order_status_history WHERE order_id = $1`,
      [order.id],
    );
    assert.deepEqual(history, [
      {
        status_kind: 'order',
        from_value: null,
        to_value: 'requested',
        actor_type: 'user',
        actor_id: buyer.id,
      },
    ]);
    const notices = await query(
      `SELECT type, params FROM notifications
        WHERE user_id = $1 AND entity_type = 'order' AND entity_id = $2`,
      [farmer.id, order.id],
    );
    assert.deepEqual(notices, [
      {
        type: 'order.requested',
        params: { order_id: order.id, order_number: order.order_number },
      },
    ]);
    // No stock is held until the farmer accepts (FR-20e).
    const [stock] = await query('SELECT available_quantity FROM listings WHERE id = $1', [
      listing.id,
    ]);
    assert.equal(stock.available_quantity, '100.000');
  });

  it('masks contact details in the note (FR-14c, FR-14d)', async () => {
    const res = await as(buyer, 'post', '/orders').send(
      orderBody(listing.id, buyerAddressId, { note: 'Please call ০১৭১২৩৪৫৬৭৮ before noon' }),
    );
    assert.equal(res.status, 201);
    assert.match(res.body.message, /hidden/);
    assert.equal(res.body.payload.buyer_note, 'Please call [hidden] before noon');
    const events = await query(
      `SELECT context, matched_kinds FROM masking_events WHERE user_id = $1 AND source_id = $2`,
      [buyer.id, res.body.payload.id],
    );
    assert.deepEqual(events, [{ context: 'order_note', matched_kinds: ['phone'] }]);
  });

  it('accepts an order from the buyer’s chat about this listing (FR-13g, FR-19b)', async () => {
    const chat = await startChat(buyer, { listing_id: listing.id });
    const order = await placeOrder(
      buyer,
      orderBody(listing.id, buyerAddressId, { conversation_id: chat.id }),
    );
    assert.equal(order.source, 'chat');
    assert.equal(order.conversation_id, chat.id);

    const other = await liveListing(farmer, { asking_price: '40.00' });
    const mismatch = await as(buyer, 'post', '/orders').send(
      orderBody(other.id, buyerAddressId, { conversation_id: chat.id }),
    );
    assert.equal(mismatch.status, 422);
    assert.equal(mismatch.body.code, 'CONVERSATION_LISTING_MISMATCH');

    const notTheirs = await as(otherBuyer, 'post', '/orders').send(
      orderBody(listing.id, otherAddressId, { conversation_id: chat.id }),
    );
    assert.equal(notTheirs.status, 404);
    assert.equal(notTheirs.body.code, 'CONVERSATION_NOT_FOUND');
  });
});

describe('FR-21, FR-22a, FR-40g reading orders', () => {
  let order;

  before(async () => {
    order = await placeOrder(buyer, orderBody(listing.id, buyerAddressId, { quantity: '15' }));
  });

  it('lists only the caller’s own orders, each side with its own fields', async () => {
    const mine = await as(buyer, 'get', '/orders?status=requested&limit=100');
    assert.equal(mine.status, 200);
    const item = mine.body.payload.items.find((row) => row.id === order.id);
    assert.equal(item.my_role, 'buyer');
    assert.equal(item.total_payable !== undefined, true);
    assert.equal(item.commission_rate, undefined);
    assert.equal(mine.body.payload.pagination.total, await orderCount(buyer.id));

    const farmers = await as(farmer, 'get', '/orders?limit=100');
    const farmerItem = farmers.body.payload.items.find((row) => row.id === order.id);
    assert.equal(farmerItem.my_role, 'farmer');
    assert.equal(farmerItem.total_payable, undefined);
    assert.equal(farmerItem.commission_rate !== undefined, true);

    const others = await as(otherBuyer, 'get', '/orders');
    assert.deepEqual(others.body.payload.items, []);
    assert.equal((await as(buyer, 'get', '/orders?status=paid')).status, 422);
    assert.deepEqual((await as(buyer, 'get', '/orders?status=cancelled')).body.payload.items, []);
  });

  it('shows the buyer the address and charges, and the farmer only the area (FR-26d, FR-1f)', async () => {
    const buyerView = (await as(buyer, 'get', `/orders/${order.id}`)).body.payload;
    assert.equal(buyerView.delivery_address.address_line, 'test_road');
    assert.equal(buyerView.commission_rate, undefined);
    assert.ok('total_payable' in buyerView);
    for (const key of ['email', 'mobile_number']) {
      assert.equal(key in buyerView.counterpart, false);
    }

    const res = await as(farmer, 'get', `/orders/${order.id}`);
    assert.equal(res.status, 200);
    const farmerView = res.body.payload;
    assert.equal(farmerView.my_role, 'farmer');
    assert.equal(farmerView.counterpart.id, buyer.id);
    assert.equal(farmerView.counterpart.business_name, 'test_business');
    assert.deepEqual(Object.keys(farmerView.delivery_address).sort(), [
      'district_id',
      'district_name_bn',
      'district_name_en',
      'upazila_id',
      'upazila_name_bn',
      'upazila_name_en',
    ]);
    for (const key of ['total_payable', 'platform_charge', 'delivery_charge', 'discount']) {
      assert.equal(key in farmerView, false, key);
    }
    assert.ok(farmerView.commission_rate);
    assert.equal(farmerView.subtotal, '750.00');
  });

  it('gives the timeline with a cursor (FR-21c)', async () => {
    const res = await as(farmer, 'get', `/orders/${order.id}/history`);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.items.length, 1);
    const [entry] = res.body.payload.items;
    assert.equal(entry.to_value, 'requested');
    assert.equal(entry.actor_role, 'buyer');
    assert.equal('actor_id' in entry, false);
    assert.equal(res.body.payload.next_cursor, null);

    const after = await as(buyer, 'get', `/orders/${order.id}/history?cursor=${entry.id}`);
    assert.deepEqual(after.body.payload.items, []);
    assert.equal((await as(buyer, 'get', `/orders/${order.id}/history?cursor=abc`)).status, 422);
  });

  it('gives the policies the order was placed under, in both languages (FR-22a)', async () => {
    const res = await as(farmer, 'get', `/orders/${order.id}/policies`);
    assert.equal(res.status, 200);
    for (const kind of ['cancellation', 'adjustment', 'settlement']) {
      assert.equal(res.body.payload[kind].version, policies[kind].version);
      assert.equal(res.body.payload[kind].body_bn, policies[kind].body_bn);
      assert.equal(res.body.payload[kind].body_en, policies[kind].body_en);
    }
  });

  it('answers 404 to anyone who is not a party (FR-40g)', async () => {
    const outsiders = [otherBuyer, await createFarmer(origin), await createAccount()];
    for (const user of outsiders) {
      for (const path of ['', '/history', '/policies']) {
        const res = await as(user, 'get', `/orders/${order.id}${path}`);
        assert.equal(res.status, 404, path);
        assert.equal(res.body.code, 'ORDER_NOT_FOUND');
      }
    }
    assert.equal((await as(buyer, 'get', `/orders/${randomUUID()}`)).status, 404);
    assert.equal((await as(buyer, 'get', '/orders/not-a-uuid')).status, 422);
  });

  it('keeps the order unchanged when the listing changes later (FR-21a)', async () => {
    const res = await as(farmer, 'patch', `/listings/${listing.id}`).send({ asking_price: '99.00' });
    assert.equal(res.status, 200);
    const view = (await as(buyer, 'get', `/orders/${order.id}`)).body.payload;
    assert.equal(view.unit_price, '50.00');
    assert.equal(view.subtotal, '750.00');
  });

  it('lets a farmer whose verification was withdrawn still follow the order (FR-3h)', async () => {
    const withdrawn = await createFarmer(origin);
    const theirs = await liveListing(withdrawn, { asking_price: '30.00' });
    const placed = await placeOrder(buyer, orderBody(theirs.id, buyerAddressId));
    await query(`UPDATE users SET role = 'general_user' WHERE id = $1`, [withdrawn.id]);

    const res = await as(withdrawn, 'get', `/orders/${placed.id}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.my_role, 'farmer');
    const list = await as(withdrawn, 'get', '/orders');
    assert.deepEqual(
      list.body.payload.items.map((item) => item.id),
      [placed.id],
    );
    // The buyer sees the farmer is no longer verified.
    const buyerView = (await as(buyer, 'get', `/orders/${placed.id}`)).body.payload;
    assert.equal(buyerView.counterpart.is_verified_farmer, false);
  });
});
