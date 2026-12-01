// FR-5, FR-6, FR-7, FR-12d, FR-33. Cloudinary and the AI check are stubbed.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, closePool, createCleanup, testName } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as, createUpazila, DHAKA, GAZIPUR } from './helpers/data.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import {
  createFarmer,
  createListing,
  listingBody,
  makeLive,
  makePending,
  removeListings,
  seedIds,
} from './helpers/listings.js';
import { addPhoto } from './helpers/photos.js';
import { imageStore } from './helpers/uploads.js';
import { createMarket, priceDays, removePriceEntries } from './helpers/prices.js';
import { fieldsIn } from './helpers/admin.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';

const cleanup = createCleanup();
const farmers = [];
const markets = [];
let ids;
let upazila;
let emptyUpazila;
let farmer;
let viewer;
let buyer;
let suspendedBuyer;
let crop;
let alias;

const createCrop = async () => {
  const nameEn = testName('crop');
  const [row] = await query(
    `INSERT INTO crops (name_bn, name_en) VALUES ($1, $2)
     RETURNING id, name_bn, name_en`,
    [`test_ফসল_${randomUUID().slice(0, 8)}`, nameEn],
  );
  cleanup.track('crops', 'id', row.id);
  return row;
};

const draftListing = (overrides = {}, owner = farmer, place = upazila) =>
  createListing(owner, listingBody(ids, place, { crop_id: crop.id, ...overrides }));

const liveListing = async (overrides, owner, place) => {
  const listing = await draftListing(overrides, owner, place);
  await makeLive(listing.id);
  return listing.id;
};

const get = (path, user = viewer) => as(user, 'get', path);

const idsAt = async (path, user) => {
  const res = await get(path, user);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.payload.items.map((item) => item.id);
};

// Every way a listing can be seen by other users.
const visibility = async (listingId, place = upazila) => {
  const [inUpazila, inSearch, page] = [
    await idsAt(`/upazilas/${place.id}/listings?limit=100`),
    await idsAt(`/listings?upazila_id=${place.id}&limit=100`),
    await get(`/listings/${listingId}`),
  ];
  return [inUpazila.includes(listingId), inSearch.includes(listingId), page.status];
};

const SHOWN = [true, true, 200];
const HIDDEN = [false, false, 404];

before(async () => {
  await retireTestAccounts();
  ids = await seedIds();
  upazila = await createUpazila(cleanup, GAZIPUR);
  emptyUpazila = await createUpazila(cleanup, GAZIPUR);
  crop = await createCrop();
  alias = `test_alias_${randomUUID().slice(0, 8)}`;
  await query(`INSERT INTO crop_aliases (crop_id, alias, lang) VALUES ($1, $2, 'en')`, [
    crop.id,
    alias,
  ]);
  farmer = await createFarmer(upazila, { cleanup });
  farmers.push(farmer.id);
  viewer = await createAccount({ cleanup });
  buyer = await createAccount({ cleanup, role: 'buyer' });
  suspendedBuyer = await createAccount({ cleanup, role: 'buyer', status: 'suspended' });
});

beforeEach(async () => {
  imageStore.reset();
  await resetRateLimits();
});

after(async () => {
  try {
    await removeListings(farmers);
    await removePriceEntries(markets);
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-5e, FR-6 requests', () => {
  it('needs a login', async () => {
    for (const path of [
      '/listings',
      `/listings/${randomUUID()}`,
      `/upazilas/${upazila.id}/listings`,
      `/upazilas/${upazila.id}/retail-prices`,
    ]) {
      assert.equal((await api().get(`/api/v1${path}`)).status, 401, path);
    }
  });

  it('validates ids, filters and paging', async () => {
    for (const path of [
      '/listings?q=',
      `/listings?q=${'a'.repeat(101)}`,
      '/listings?q=a&q=b',
      '/listings?district_id=0',
      '/listings?upazila_id=x',
      '/listings?crop_id=1.5',
      '/listings?limit=101',
      '/listings?page=0',
      '/listings/not-a-uuid',
      '/upazilas/abc/listings',
      '/upazilas/0/retail-prices',
    ]) {
      assert.equal((await get(path)).status, 422, path);
    }
    assert.deepEqual(fieldsIn(await get('/listings?crop_id=x&limit=500')), ['crop_id', 'limit']);
  });

  it('answers 404 for an upazila or listing that does not exist', async () => {
    for (const path of [
      '/upazilas/2147483647/listings',
      '/upazilas/2147483647/retail-prices',
      `/listings/${randomUUID()}`,
    ]) {
      assert.equal((await get(path)).status, 404, path);
    }
  });
});

describe('FR-5c, FR-6d, FR-12d only live listings', () => {
  it('hides drafts, waiting, paused, archived and sold-out listings', async () => {
    const draft = (await draftListing()).id;
    const pending = (await draftListing()).id;
    await makePending(pending);
    const paused = await liveListing();
    await as(farmer, 'post', `/listings/${paused}/pause`);
    const archived = await liveListing();
    await as(farmer, 'post', `/listings/${archived}/archive`);
    const soldOut = await liveListing({ available_quantity: '0' });
    const live = await liveListing();

    for (const id of [draft, pending, paused, archived, soldOut]) {
      assert.deepEqual(await visibility(id), HIDDEN, id);
      assert.equal((await get(`/listings/${id}`, farmer)).status, 404, 'hidden from its farmer too');
    }
    assert.deepEqual(await visibility(live), SHOWN);
  });

  it('hides a suspended or withdrawn owner and shows them again after', async () => {
    const owner = await createFarmer(upazila, { cleanup });
    farmers.push(owner.id);
    const id = await liveListing({}, owner);
    const set = (column, value) =>
      query(`UPDATE users SET ${column} = $2 WHERE id = $1`, [owner.id, value]);

    for (const [column, away, back] of [
      ['account_status', 'suspended', 'active'],
      ['role', 'general_user', 'farmer'],
    ]) {
      await set(column, away);
      assert.deepEqual(await visibility(id), HIDDEN, away);
      await set(column, back);
      assert.deepEqual(await visibility(id), SHOWN, back);
    }
  });

  it('shows the approved version while an edit waits (FR-12b)', async () => {
    const id = await liveListing({ description: 'approved text' });
    await as(farmer, 'patch', `/listings/${id}/content`).send({ description: 'unreviewed text' });

    const res = await get(`/listings/${id}`);

    assert.equal(res.body.payload.description, 'approved text');
  });
});

describe('FR-6 search and filters', () => {
  it('finds a crop by Bengali name, part of the English name and alias', async () => {
    const id = await liveListing();
    const otherCrop = await liveListing({ crop_id: ids.crop_id });

    for (const term of [crop.name_bn, crop.name_en.slice(3).toUpperCase(), alias.slice(0, -2)]) {
      const found = await idsAt(`/listings?q=${encodeURIComponent(term)}&limit=100`);

      assert.ok(found.includes(id), term);
      assert.ok(!found.includes(otherCrop), term);
    }
  });

  it('treats % and _ as ordinary characters', async () => {
    const id = await liveListing();

    for (const term of [`test%${crop.name_en.slice(-8)}`, `${crop.name_en.slice(0, -1)}_`]) {
      const found = await idsAt(`/listings?q=${encodeURIComponent(term)}&limit=100`);

      assert.ok(!found.includes(id), term);
    }
  });

  it('filters by district, upazila and crop, and keeps unpriced listings (FR-6b, FR-6c)', async () => {
    const dhakaUpazila = await createUpazila(cleanup, DHAKA);
    const owner = await createFarmer(dhakaUpazila, { cleanup });
    farmers.push(owner.id);
    const unpriced = await liveListing();
    const priced = await liveListing({ asking_price: '45.50', farmer_grade: 'A' });
    const elsewhere = await liveListing({}, owner, dhakaUpazila);

    const res = await get(`/listings?crop_id=${crop.id}&district_id=${GAZIPUR}&limit=100`);
    const found = res.body.payload.items;
    const byId = (id) => found.find((item) => item.id === id);

    assert.equal(byId(unpriced).asking_price, null);
    assert.equal(byId(unpriced).price_negotiable, true);
    assert.equal(byId(priced).asking_price, '45.50');
    assert.equal(byId(priced).price_negotiable, false);
    assert.equal(byId(priced).grade_source, 'farmer');
    assert.equal(byId(elsewhere), undefined);
    assert.deepEqual(await idsAt(`/listings?upazila_id=${dhakaUpazila.id}`), [elsewhere]);
    assert.deepEqual(await idsAt(`/listings?upazila_id=${upazila.id}&crop_id=2147483647`), []);
  });

  it('paginates without repeating a listing', async () => {
    await liveListing();
    await liveListing();
    const page = (number) => get(`/listings?crop_id=${crop.id}&limit=1&page=${number}`);

    const [first, second] = [await page(1), await page(2)];

    assert.ok(first.body.payload.pagination.total >= 2);
    assert.notEqual(first.body.payload.items[0].id, second.body.payload.items[0].id);
  });
});

describe('FR-7 listing page', () => {
  it('shows the listing and farmer without contact or capture details', async () => {
    await query('UPDATE users SET mobile_number = $2 WHERE id = $1', [farmer.id, '01712345678']);
    const draft = await draftListing({
      variety: 'test_variety',
      pickup_area: 'test_area',
      packaging: [{ packaging_type: 'sack', weight_kg: '40' }],
    });
    const photo = await addPhoto(farmer, draft.id, {
      fields: { capture_source: 'camera', gps_lat: '23.810000', gps_lng: '90.410000' },
    });
    await makeLive(draft.id);

    const res = await get(`/listings/${draft.id}`);

    assert.equal(res.status, 200, JSON.stringify(res.body));
    const page = res.body.payload;
    assert.equal(page.variety, 'test_variety');
    assert.equal(page.pickup_area, 'test_area');
    assert.deepEqual(page.packaging, [{ packaging_type: 'sack', weight_kg: '40.000' }]);
    assert.equal(page.available_quantity, '100.000');
    assert.equal(page.min_purchase_quantity, '10.000');
    assert.equal(page.availability_date, '2027-01-15');
    assert.equal(page.price_negotiable, true);
    assert.deepEqual(Object.keys(page.photos[0]).sort(), ['height', 'id', 'position', 'url', 'width']);
    assert.equal(page.photos[0].id, photo.id);
    assert.equal(page.farmer.id, farmer.id);
    assert.equal(page.farmer.full_name, 'test_user');
    assert.equal(page.farmer.verified, true);
    assert.equal(page.farmer.upazila_name_en, upazila.name_en);
    const text = JSON.stringify(res.body);
    for (const secret of ['01712345678', farmer.email, 'gps_', 'storage_key', 'captured_at']) {
      assert.ok(!text.includes(secret), secret);
    }
    const list = await get(`/upazilas/${upazila.id}/listings?limit=100`);
    const card = list.body.payload.items.find((item) => item.id === draft.id);
    assert.equal(card.cover_photo_url, page.photos[0].url);
  });

  it('offers actions to an active buyer only, and tells general users to apply (FR-7e)', async () => {
    const id = await liveListing();
    const admin = await createAdmin([], { cleanup });

    for (const [user, actions, hint] of [
      [viewer, [], 'APPLY_AS_BUYER'],
      [buyer, ['chat', 'order'], null],
      [suspendedBuyer, [], null],
      [farmer, [], null],
      [admin, [], null],
    ]) {
      const res = await get(`/listings/${id}`, user);

      assert.deepEqual(res.body.payload.allowed_actions, actions);
      assert.equal(res.body.payload.apply_hint, hint);
    }
  });
});

describe('FR-33 retail price sidebar', () => {
  it('shows current retail prices from the district and Dhaka reference markets', async () => {
    const days = await priceDays();
    const admin = await createAdmin(['price_entries']);
    const place = await createUpazila(cleanup, GAZIPUR);
    const owner = await createFarmer(place, { cleanup });
    farmers.push(owner.id);
    const listingId = await liveListing({}, owner, place);
    const otherCrop = await createCrop();
    const local = await createMarket(cleanup, GAZIPUR);
    const reference = await createMarket(cleanup, DHAKA, { isDhakaReference: true });
    const faraway = await createMarket(cleanup, DHAKA);
    const closed = await createMarket(cleanup, GAZIPUR);
    markets.push(local, reference, faraway, closed);

    const add = async (marketId, overrides = {}) => {
      const res = await as(admin, 'post', '/admin/price-entries').send({
        price_type: 'retail',
        crop_id: crop.id,
        market_id: marketId,
        price: '52.00',
        unit_id: ids.unit_id,
        observed_on: days.today,
        source: testName('source'),
        ...overrides,
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return res.body.payload.id;
    };
    const shown = [
      await add(local),
      await add(reference),
      await add(local, { observed_on: days.oldest_current }),
    ];
    await add(local, { observed_on: days.stale });
    await add(local, { price_type: 'farm_gate' });
    await add(local, { crop_id: otherCrop.id });
    await add(faraway);
    await add(closed);
    await query('UPDATE markets SET is_active = false WHERE id = $1', [closed]);
    const expired = await add(local);
    await as(admin, 'post', `/admin/price-entries/${expired}/expire`);

    const res = await get(`/upazilas/${place.id}/retail-prices?limit=100`);

    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.payload.price_kind, 'retail');
    assert.deepEqual(res.body.payload.items.map((item) => item.id).sort(), [...shown].sort());
    const [item] = res.body.payload.items;
    assert.equal(item.price, '52.00');
    assert.equal(item.unit_code, 'kg');
    assert.equal(item.crop_name_en, crop.name_en);
    assert.ok(item.market_name_en && item.observed_on && item.source);

    // FR-3h: with the owner suspended, the crop is no longer listed here.
    await query(`UPDATE users SET account_status = 'suspended' WHERE id = $1`, [owner.id]);
    const hidden = await get(`/upazilas/${place.id}/retail-prices`);
    assert.deepEqual(hidden.body.payload.items, []);
    assert.deepEqual(await visibility(listingId, place), HIDDEN);
  });

  it('says there is no recent price information (FR-33d)', async () => {
    const res = await get(`/upazilas/${emptyUpazila.id}/retail-prices`);

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.payload.items, []);
    assert.equal(res.body.message, 'No recent price information');
  });
});
