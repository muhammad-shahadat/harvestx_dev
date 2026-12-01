// listing_stock_movements is append-only, so these listings, farmers and the upazila stay on the
// database, marked with the test prefix. The accounts are retired afterwards.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { closePool } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as, createUpazila, DHAKA } from './helpers/data.js';
import { retireTestAccounts } from './helpers/staff.js';
import {
  createFarmer,
  createListing,
  listingBody,
  listingRow,
  makeLive,
  seedIds,
} from './helpers/listings.js';

// Never run: nothing registered here can be deleted.
const keep = { track: () => {} };
let ids;
let upazila;
let farmer;
let other;

before(async () => {
  ids = await seedIds();
  upazila = await createUpazila(keep, DHAKA);
  farmer = await createFarmer(upazila);
  other = await createFarmer(upazila);
});

after(async () => {
  try {
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

const newListing = (overrides) =>
  createListing(farmer, listingBody(ids, upazila, overrides));

const adjust = (listingId, delta, user = farmer) =>
  as(user, 'post', `/listings/${listingId}/stock-adjustments`).send({ delta });

const movements = (listingId) =>
  query(
    `SELECT delta, reason, actor_id FROM listing_stock_movements
      WHERE listing_id = $1 ORDER BY id`,
    [listingId],
  );

describe('FR-9i stock', () => {
  it('adds and removes stock, and records each change', async () => {
    const listing = await newListing({ available_quantity: '10' });

    const added = await adjust(listing.id, '2.5');
    const emptied = await adjust(listing.id, '-12.5');

    assert.equal(added.status, 201);
    assert.equal(added.body.payload.available_quantity, '12.500');
    assert.equal(emptied.body.payload.available_quantity, '0.000');
    assert.equal(emptied.body.payload.out_of_stock, true);
    assert.deepEqual(await movements(listing.id), [
      { delta: '2.500', reason: 'manual', actor_id: farmer.id },
      { delta: '-12.500', reason: 'manual', actor_id: farmer.id },
    ]);
  });

  it('never goes below zero or past the column limit', async () => {
    const listing = await newListing({ available_quantity: '5' });

    const tooMuch = await adjust(listing.id, '-5.001');
    const tooLarge = await adjust(listing.id, '99999999999.999');

    assert.equal(tooMuch.status, 409);
    assert.equal(tooMuch.body.code, 'INSUFFICIENT_STOCK');
    assert.equal(tooLarge.status, 409);
    assert.equal(tooLarge.body.code, 'STOCK_LIMIT_EXCEEDED');
    assert.equal((await listingRow(listing.id)).available_quantity, '5.000');
    assert.equal((await movements(listing.id)).length, 0);
  });

  it('stays at zero or above when removals compete (FR-20f)', async () => {
    const listing = await newListing({ available_quantity: '10' });

    const results = await Promise.all(Array.from({ length: 5 }, () => adjust(listing.id, '-4')));

    assert.deepEqual(results.map((res) => res.status).sort(), [201, 201, 409, 409, 409]);
    assert.equal((await listingRow(listing.id)).available_quantity, '2.000');
    assert.equal((await movements(listing.id)).length, 2);
  });

  it('records the difference when the quantity is set outright (FR-12b)', async () => {
    const listing = await newListing({ available_quantity: '100' });
    const set = (quantity) =>
      as(farmer, 'patch', `/listings/${listing.id}`).send({
        available_quantity: quantity,
        min_purchase_quantity: '5',
      });

    const lowered = await set('60.25');
    const unchanged = await set('60.250');

    assert.equal(lowered.status, 200);
    assert.equal(lowered.body.payload.available_quantity, '60.250');
    assert.equal(lowered.body.payload.min_purchase_quantity, '5.000');
    assert.equal(unchanged.status, 200);
    assert.deepEqual(await movements(listing.id), [
      { delta: '-39.750', reason: 'manual', actor_id: farmer.id },
    ]);
  });

  it('refuses an archived listing', async () => {
    const listing = await newListing();
    await as(farmer, 'post', `/listings/${listing.id}/archive`);

    const res = await adjust(listing.id, '1');

    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'LISTING_NOT_EDITABLE');
  });

  it('pages movements by cursor and hides them from others (FR-8e)', async () => {
    const listing = await newListing();
    await makeLive(listing.id);
    for (const delta of ['1', '2', '3']) {
      await adjust(listing.id, delta);
    }
    const path = `/listings/${listing.id}/stock-movements`;

    const first = await as(farmer, 'get', `${path}?limit=2`);
    const second = await as(farmer, 'get', `${path}?limit=2&cursor=${first.body.payload.next_cursor}`);
    const outsider = await as(other, 'get', path);
    const intrusion = await adjust(listing.id, '-1', other);

    assert.deepEqual(first.body.payload.items.map((item) => item.delta), ['3.000', '2.000']);
    assert.deepEqual(second.body.payload.items.map((item) => item.delta), ['1.000']);
    assert.equal(second.body.payload.next_cursor, null);
    assert.equal(outsider.status, 404);
    assert.equal(intrusion.status, 404);
    assert.equal((await listingRow(listing.id)).available_quantity, '106.000');
  });
});
