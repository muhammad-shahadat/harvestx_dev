// No test here changes a quantity: that writes an append-only stock movement, and these rows are
// all removed again. See listingStock.test.js.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, closePool, createCleanup, testName } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as, createUpazila, DHAKA, GAZIPUR } from './helpers/data.js';
import { createAccount } from './helpers/staff.js';
import {
  createFarmer,
  createListing,
  listingBody,
  listingRow,
  makeLive,
  makePending,
  removeListings,
  revisionRows,
  seedIds,
} from './helpers/listings.js';

const cleanup = createCleanup();
const farmers = [];
let ids;
let upazila;
let gazipurUpazila;
let owner;
let other;

const newFarmer = async (options) => {
  const farmer = await createFarmer(upazila, { cleanup, ...options });
  farmers.push(farmer.id);
  return farmer;
};

const body = (overrides) => listingBody(ids, upazila, overrides);
const newListing = (farmer = owner, overrides = {}) => createListing(farmer, body(overrides));

before(async () => {
  ids = await seedIds();
  upazila = await createUpazila(cleanup, DHAKA);
  gazipurUpazila = await createUpazila(cleanup, GAZIPUR);
  owner = await newFarmer();
  other = await newFarmer();
});

after(async () => {
  try {
    await removeListings(farmers);
    await cleanup.run();
  } finally {
    await closePool();
  }
});

// Every endpoint that names a listing, with a body that passes validation.
const idRequests = (id) => [
  ['get', `/farmers/me/listings/${id}`],
  ['patch', `/listings/${id}`, { asking_price: '99' }],
  ['patch', `/listings/${id}/content`, { variety: 'test_taken over' }],
  ['post', `/listings/${id}/pause`],
  ['post', `/listings/${id}/resume`],
  ['post', `/listings/${id}/archive`],
  ['post', `/listings/${id}/stock-adjustments`, { delta: '-1' }],
  ['get', `/listings/${id}/stock-movements`],
];

describe('FR-8e listing access', () => {
  it('needs a login', async () => {
    for (const [method, path] of [['post', '/listings'], ...idRequests(randomUUID())]) {
      const res = await api()[method](`/api/v1${path}`);

      assert.equal(res.status, 401, `${method} ${path}`);
    }
  });

  it('answers 404 to another farmer on every endpoint and changes nothing', async () => {
    const listing = await newListing();
    await makeLive(listing.id);
    const before = await listingRow(listing.id);

    for (const [method, path, payload] of idRequests(listing.id)) {
      const res = await as(other, method, path).send(payload);

      assert.equal(res.status, 404, `${method} ${path}`);
      assert.equal(res.body.code, 'LISTING_NOT_FOUND');
    }

    assert.deepEqual(await listingRow(listing.id), before);
    assert.equal((await revisionRows(listing.id)).length, 1);
  });

  it('refuses a general user (FR-8a)', async () => {
    const user = await createAccount({ cleanup });

    const created = await as(user, 'post', '/listings').send(body());
    const listed = await as(user, 'get', '/farmers/me/listings');

    assert.equal(created.status, 403);
    assert.equal(listed.status, 403);
  });

  it('lets a suspended farmer pause but not create, edit, resume or adjust (FR-2e)', async () => {
    const farmer = await newFarmer();
    const listing = await newListing(farmer);
    await makeLive(listing.id);
    await query("UPDATE users SET account_status = 'suspended' WHERE id = $1", [farmer.id]);

    const refused = [
      as(farmer, 'post', '/listings').send(body()),
      as(farmer, 'patch', `/listings/${listing.id}`).send({ asking_price: '50' }),
      as(farmer, 'patch', `/listings/${listing.id}/content`).send({ variety: 'test_new' }),
      as(farmer, 'post', `/listings/${listing.id}/resume`),
      as(farmer, 'post', `/listings/${listing.id}/stock-adjustments`).send({ delta: '1' }),
    ];
    for (const request of refused) {
      const res = await request;
      assert.equal(res.status, 403);
      assert.equal(res.body.code, 'ACCOUNT_SUSPENDED');
    }
    const paused = await as(farmer, 'post', `/listings/${listing.id}/pause`);

    assert.equal(paused.status, 200);
    assert.equal(paused.body.payload.status, 'paused');
  });

  it('lets a withdrawn farmer read and archive but not edit (FR-3h)', async () => {
    const farmer = await newFarmer();
    const listing = await newListing(farmer);
    await query("UPDATE users SET role = 'general_user' WHERE id = $1", [farmer.id]);

    const edited = await as(farmer, 'patch', `/listings/${listing.id}`).send({
      asking_price: '50',
    });
    const read = await as(farmer, 'get', `/farmers/me/listings/${listing.id}`);
    const archived = await as(farmer, 'post', `/listings/${listing.id}/archive`);

    assert.equal(edited.status, 403);
    assert.equal(read.status, 200);
    assert.equal(archived.status, 200);
  });
});

describe('FR-9 creating a draft', () => {
  it('validates the body', async () => {
    const cases = [
      [{ crop_id: undefined }, 'crop_id'],
      [{ available_quantity: 100 }, 'available_quantity'],
      [{ available_quantity: '-1' }, 'available_quantity'],
      [{ min_purchase_quantity: '0' }, 'min_purchase_quantity'],
      [{ availability_date: '2027-02-30' }, 'availability_date'],
      [{ asking_price: '0' }, 'asking_price'],
      [{ asking_price: '1.234' }, 'asking_price'],
      [{ farmer_grade: 'D' }, 'farmer_grade'],
      [{ description: 'x'.repeat(2001) }, 'description'],
      [{ packaging: [{ packaging_type: 'sack' }] }, 'packaging[0].weight_kg'],
      [{ packaging: [{ packaging_type: 'box', weight_kg: '5' }] }, 'packaging[0].packaging_type'],
      [{ upazila_id: gazipurUpazila.id }, 'upazila_id'],
      [{ unit_id: 999999 }, 'unit_id'],
    ];
    for (const [overrides, field] of cases) {
      const res = await as(owner, 'post', '/listings').send(body(overrides));

      assert.equal(res.status, 422, field);
      assert.equal(res.body.errors[0].field, field);
    }
  });

  it('refuses an inactive crop (FR-36g)', async () => {
    const [crop] = await query(
      `INSERT INTO crops (name_bn, name_en, is_active) VALUES ($1, $1, false) RETURNING id`,
      [testName('crop')],
    );
    cleanup.track('crops', 'id', crop.id);

    const res = await as(owner, 'post', '/listings').send(body({ crop_id: crop.id }));

    assert.equal(res.status, 422);
    assert.equal(res.body.errors[0].field, 'crop_id');
  });

  it('saves a draft with its first revision, as text amounts and a plain date (FR-8a)', async () => {
    const listing = await newListing(owner, {
      asking_price: '45.50',
      farmer_grade: 'A',
      variety: 'test_variety',
      description: 'test_first line\nsecond line',
      packaging: [
        { packaging_type: 'sack', weight_kg: '50' },
        { packaging_type: 'crate', weight_kg: '20.5' },
      ],
    });

    assert.equal(listing.status, 'draft');
    assert.equal(listing.available_quantity, '100.000');
    assert.equal(listing.asking_price, '45.50');
    assert.equal(listing.availability_date, '2027-01-15');
    assert.equal(listing.out_of_stock, false);
    assert.equal(listing.live_revision, null);
    assert.equal(listing.latest_revision.status, 'draft');
    assert.deepEqual(listing.latest_revision.packaging, [
      { packaging_type: 'sack', weight_kg: '50.000' },
      { packaging_type: 'crate', weight_kg: '20.500' },
    ]);
    assert.deepEqual(listing.masked_fields, []);
    // Crop and location reach `listings` only on approval.
    assert.equal((await listingRow(listing.id)).crop_id, null);
  });

  it('stores only masked text and records the event (FR-14c, FR-14d, FR-14e)', async () => {
    const res = await as(owner, 'post', '/listings').send(
      body({
        description: 'test_call ০১৭১২-৩৪৫৬৭৮ or mail me@example.com',
        pickup_area: 'test_see www.example.com',
      }),
    );

    assert.equal(res.status, 201);
    assert.deepEqual(res.body.payload.masked_fields, ['description', 'pickup_area']);
    assert.match(res.body.message, /hidden/);
    const [revision] = await revisionRows(res.body.payload.id);
    assert.equal(revision.description, 'test_call [hidden] or mail [hidden]');
    assert.equal(revision.pickup_area, 'test_see [hidden]');
    const events = await query(
      'SELECT user_id, context, matched_kinds FROM masking_events WHERE source_id = $1',
      [revision.id],
    );
    assert.equal(events.length, 1);
    assert.equal(events[0].user_id, owner.id);
    assert.equal(events[0].context, 'listing_description');
    assert.deepEqual(events[0].matched_kinds.toSorted(), ['email', 'phone', 'url']);
  });
});

describe('FR-12b editing', () => {
  it('validates ids and empty changes', async () => {
    const listing = await newListing();

    const badId = await as(owner, 'patch', '/listings/abc').send({ asking_price: '1' });
    const nothing = await as(owner, 'patch', `/listings/${listing.id}`).send({});
    const noContent = await as(owner, 'patch', `/listings/${listing.id}/content`).send({});
    const badDelta = await as(owner, 'post', `/listings/${listing.id}/stock-adjustments`).send({
      delta: '0',
    });

    for (const res of [badId, nothing, noContent, badDelta]) {
      assert.equal(res.status, 422);
    }
  });

  it('applies price, grade and date at once and keeps a live listing live', async () => {
    const listing = await newListing(owner, { asking_price: '40' });
    await makeLive(listing.id);

    const res = await as(owner, 'patch', `/listings/${listing.id}`).send({
      asking_price: null,
      farmer_grade: 'B',
      availability_date: '2027-03-01',
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.payload.status, 'live');
    assert.equal(res.body.payload.asking_price, null);
    assert.equal(res.body.payload.farmer_grade, 'B');
    assert.equal(res.body.payload.availability_date, '2027-03-01');
  });

  it('allows a new unit only before the first submit', async () => {
    const listing = await newListing();

    const draft = await as(owner, 'patch', `/listings/${listing.id}`).send({
      unit_id: ids.other_unit_id,
    });
    await makeLive(listing.id);
    const live = await as(owner, 'patch', `/listings/${listing.id}`).send({
      unit_id: ids.unit_id,
    });

    assert.equal(draft.status, 200);
    assert.equal(draft.body.payload.unit_id, ids.other_unit_id);
    assert.equal(live.status, 409);
    assert.equal(live.body.code, 'LISTING_UNIT_FIXED');
  });

  it('edits the draft in place', async () => {
    const listing = await newListing(owner, { description: 'test_old' });

    const res = await as(owner, 'patch', `/listings/${listing.id}/content`).send({
      crop_id: ids.other_crop_id,
      description: null,
    });

    assert.equal(res.status, 200);
    const revisions = await revisionRows(listing.id);
    assert.equal(revisions.length, 1);
    assert.equal(revisions[0].crop_id, ids.other_crop_id);
    assert.equal(revisions[0].description, null);
  });

  it('leaves the live version visible and copies it into a new draft', async () => {
    const listing = await newListing(owner, {
      variety: 'test_old variety',
      pickup_area: 'test_old area',
      packaging: [{ packaging_type: 'sack', weight_kg: '50' }],
    });
    await makeLive(listing.id);

    const res = await as(owner, 'patch', `/listings/${listing.id}/content`).send({
      variety: 'test_new variety',
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.payload.status, 'live');
    assert.equal(res.body.payload.live_revision.variety, 'test_old variety');
    assert.equal(res.body.payload.latest_revision.variety, 'test_new variety');
    assert.equal(res.body.payload.latest_revision.pickup_area, 'test_old area');
    assert.deepEqual(res.body.payload.latest_revision.packaging, [
      { packaging_type: 'sack', weight_kg: '50.000' },
    ]);
    const revisions = await revisionRows(listing.id);
    assert.deepEqual(
      revisions.map((revision) => [revision.revision_no, revision.status]),
      [
        [1, 'approved'],
        [2, 'draft'],
      ],
    );
  });

  it('supersedes a pending revision, so stale content cannot be approved', async () => {
    const listing = await newListing();
    await makePending(listing.id);

    const res = await as(owner, 'patch', `/listings/${listing.id}/content`).send({
      variety: 'test_changed',
      packaging: [],
    });

    assert.equal(res.status, 200);
    const row = await listingRow(listing.id);
    assert.equal(row.status, 'draft');
    assert.equal(row.pending_revision_id, null);
    assert.deepEqual(
      (await revisionRows(listing.id)).map((revision) => revision.status),
      ['superseded', 'draft'],
    );
  });

  it('checks the upazila against the district already saved', async () => {
    const listing = await newListing();

    const res = await as(owner, 'patch', `/listings/${listing.id}/content`).send({
      upazila_id: gazipurUpazila.id,
    });

    assert.equal(res.status, 422);
    assert.equal(res.body.errors[0].field, 'upazila_id');
  });
});

describe('FR-8c, FR-8d pause, resume and archive', () => {
  it('moves only along the allowed states', async () => {
    const listing = await newListing();
    const act = (action) => as(owner, 'post', `/listings/${listing.id}/${action}`);

    const pauseDraft = await act('pause');
    await makeLive(listing.id);
    const resumeLive = await act('resume');
    const paused = await act('pause');
    const pausedAgain = await act('pause');
    const resumed = await act('resume');
    const archived = await act('archive');
    const archivedAgain = await act('archive');
    const resumeArchived = await act('resume');
    const edit = await as(owner, 'patch', `/listings/${listing.id}`).send({ asking_price: '1' });
    const content = await as(owner, 'patch', `/listings/${listing.id}/content`).send({
      variety: 'test_late',
    });

    for (const res of [pauseDraft, resumeLive, pausedAgain, archivedAgain, resumeArchived]) {
      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'INVALID_LISTING_STATE');
    }
    assert.equal(paused.body.payload.status, 'paused');
    assert.equal(resumed.body.payload.status, 'live');
    assert.equal(archived.body.payload.status, 'archived');
    for (const res of [edit, content]) {
      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'LISTING_NOT_EDITABLE');
    }
  });

  it('withdraws a pending revision on archive', async () => {
    const listing = await newListing();
    await makePending(listing.id);

    const res = await as(owner, 'post', `/listings/${listing.id}/archive`);

    assert.equal(res.status, 200);
    assert.equal((await listingRow(listing.id)).pending_revision_id, null);
    assert.equal((await revisionRows(listing.id))[0].status, 'superseded');
  });
});

describe('FR-8a own listings', () => {
  it('pages through all statuses of the caller only', async () => {
    const farmer = await newFarmer();
    const first = await newListing(farmer);
    const second = await newListing(farmer);
    await as(farmer, 'post', `/listings/${first.id}/archive`);

    const page1 = await as(farmer, 'get', '/farmers/me/listings?limit=1');
    const page2 = await as(farmer, 'get', '/farmers/me/listings?limit=1&page=2');

    assert.deepEqual(page1.body.payload.pagination, {
      page: 1,
      limit: 1,
      total: 2,
      total_pages: 2,
    });
    assert.equal(page1.body.payload.items[0].id, second.id);
    assert.equal(page2.body.payload.items[0].id, first.id);
    assert.equal(page2.body.payload.items[0].status, 'archived');
    assert.ok(page1.body.payload.items[0].crop_name_en);
  });
});
