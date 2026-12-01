// FR-8b, FR-9b, FR-10, FR-11. Cloudinary and the AI check are stubbed.
// No test here changes a quantity, so every row can be removed again.
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, closePool, createCleanup, testName } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as, createUpazila, DHAKA } from './helpers/data.js';
import { createAccount, retireTestAccounts } from './helpers/staff.js';
import {
  createFarmer,
  createListing,
  listingBody,
  listingRow,
  makeLive,
  removeListings,
  revisionRows,
  seedIds,
} from './helpers/listings.js';
import {
  addPhoto,
  photoCount,
  photoRow,
  revisionPhotoIds,
  submitListing,
  uploadPhoto,
} from './helpers/photos.js';
import { imageStore, jpeg, png, webp } from './helpers/uploads.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { setImageChecker } from '../src/services/aiCheckService.js';

const cleanup = createCleanup();
const farmers = [];
let ids;
let upazila;
let owner;
let other;
let rules;

const newFarmer = async (options) => {
  const farmer = await createFarmer(upazila, { cleanup, ...options });
  farmers.push(farmer.id);
  return farmer;
};
const newListing = (farmer = owner) => createListing(farmer, listingBody(ids, upazila));

const detail = async (listingId, farmer = owner) =>
  (await as(farmer, 'get', `/farmers/me/listings/${listingId}`)).body.payload;

const answers = (result) => async () => ({ result });

// Fills a draft without going through the API, for the limit tests.
const insertPhotos = async (listingId, revisionId, count) => {
  await query(
    `WITH added AS (
       INSERT INTO listing_photos (listing_id, storage_key, byte_size, capture_source)
       SELECT $1, 'test_harvestx/listings/' || gen_random_uuid(), 64, 'gallery'
         FROM generate_series(1, $3)
       RETURNING id)
     INSERT INTO revision_photos (revision_id, photo_id, position)
     SELECT $2, id, row_number() OVER () FROM added`,
    [listingId, revisionId, count],
  );
};

before(async () => {
  ids = await seedIds();
  upazila = await createUpazila(cleanup, DHAKA);
  owner = await newFarmer();
  other = await newFarmer();
  rules = (await as(owner, 'get', '/listing-upload-rules')).body.payload;
});

beforeEach(async () => {
  imageStore.reset();
  await resetRateLimits();
});

afterEach(() => setImageChecker());

after(async () => {
  try {
    await removeListings(farmers);
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

// Every farmer endpoint of this step that names a listing, with a body that passes validation.
const idRequests = (listingId, photoId) => [
  ['post', `/listings/${listingId}/photos/${photoId}/recheck`],
  ['post', `/listings/${listingId}/photos/${photoId}/send-to-review`],
  ['put', `/listings/${listingId}/photos/order`, { photo_ids: [photoId] }],
  ['delete', `/listings/${listingId}/photos/${photoId}`],
  ['post', `/listings/${listingId}/submit`],
];

describe('FR-8e access to photos and submission', () => {
  it('needs a login', async () => {
    const requests = [
      ['get', '/listing-upload-rules'],
      ['post', `/listings/${randomUUID()}/photos`],
      ...idRequests(randomUUID(), randomUUID()),
    ];
    for (const [method, path] of requests) {
      const res = await api()[method](`/api/v1${path}`);

      assert.equal(res.status, 401, `${method} ${path}`);
    }
  });

  it('answers 404 to another farmer on every endpoint and changes nothing', async () => {
    const listing = await newListing();
    const photo = await addPhoto(owner, listing.id);
    const before = { listing: await listingRow(listing.id), photo: await photoRow(photo.id) };
    imageStore.reset();

    const upload = await uploadPhoto(other, listing.id);
    assert.equal(upload.status, 404);
    assert.equal(upload.body.code, 'LISTING_NOT_FOUND');
    for (const [method, path, body] of idRequests(listing.id, photo.id)) {
      const res = await as(other, method, path).send(body);

      assert.equal(res.status, 404, `${method} ${path}`);
    }

    assert.equal(imageStore.uploads.length, 0);
    assert.deepEqual(await listingRow(listing.id), before.listing);
    assert.deepEqual(await photoRow(photo.id), before.photo);
    assert.equal(await photoCount(listing.id), 1);
  });

  it('does not let a farmer act on another listing\'s photo through their own', async () => {
    const theirs = await newListing(other);
    const photo = await addPhoto(other, theirs.id);
    const mine = await newListing();
    await addPhoto(owner, mine.id);

    for (const [method, path] of [
      ['post', `/listings/${mine.id}/photos/${photo.id}/recheck`],
      ['post', `/listings/${mine.id}/photos/${photo.id}/send-to-review`],
      ['delete', `/listings/${mine.id}/photos/${photo.id}`],
    ]) {
      const res = await as(owner, method, path);

      assert.equal(res.status, 404, `${method} ${path}`);
      assert.equal(res.body.code, 'PHOTO_NOT_FOUND');
    }
    const order = await as(owner, 'put', `/listings/${mine.id}/photos/order`).send({
      photo_ids: [photo.id],
    });
    assert.equal(order.status, 422);
  });

  it('refuses the wrong role and a suspended account', async () => {
    const general = await createAccount({ cleanup });
    const suspended = await newFarmer({ status: 'suspended' });
    const listing = await newListing();

    for (const user of [general, suspended]) {
      for (const path of [
        `/listings/${listing.id}/photos/${randomUUID()}/recheck`,
        `/listings/${listing.id}/submit`,
      ]) {
        assert.equal((await as(user, 'post', path)).status, 403, path);
      }
      assert.equal((await uploadPhoto(user, listing.id)).status, 403);
    }
    assert.equal((await as(general, 'get', '/listing-upload-rules')).status, 403);
    assert.equal(imageStore.uploads.length, 0);
  });
});

describe('FR-10a upload', () => {
  it('tells the farmer the limits', () => {
    assert.ok(rules.max_bytes > 0);
    assert.ok(rules.max_count >= 1);
    assert.ok(rules.allowed_types.includes('image/jpeg'));
  });

  it('stores a public photo with its GPS and time, and the stubbed check says uncertain', async () => {
    const listing = await newListing();

    const res = await uploadPhoto(owner, listing.id, {
      file: jpeg(),
      fields: {
        capture_source: 'camera',
        captured_at: '2027-01-10T08:30:00+06:00',
        gps_lat: '23.810300',
        gps_lng: '90.412500',
      },
    });

    assert.equal(res.status, 201);
    const photo = res.body.payload;
    assert.equal(photo.ai_result, 'uncertain');
    assert.equal(photo.ai_check_automated, true);
    assert.equal(photo.captured_at, '2027-01-10T02:30:00.000Z');
    assert.ok(photo.url.startsWith('https://images.test/'));
    assert.equal(photo.storage_key, undefined);
    assert.equal(imageStore.uploads[0].isPublic, true);
    assert.equal(imageStore.uploads[0].folder, 'listings');
    assert.match(res.headers['ratelimit-policy'], /60;w=3600/);

    const row = await photoRow(photo.id);
    assert.equal(row.storage_key, imageStore.uploads[0].storageKey);
    assert.equal(row.gps_lat, '23.810300');
    assert.equal(row.gps_lng, '90.412500');
    assert.equal(row.width, 800);
    assert.ok(row.ai_checked_at);
    assert.ok(row.ai_crop_name_checked);

    const saved = (await detail(listing.id)).latest_revision.photos;
    assert.deepEqual(
      saved.map((item) => [item.id, item.position, item.url]),
      [[photo.id, 1, photo.url]],
    );
    assert.equal(saved[0].storage_key, undefined);
  });

  it('accepts a gallery photo without GPS (FR-10g)', async () => {
    const listing = await newListing();

    const photo = await addPhoto(owner, listing.id, {
      file: webp(),
      fields: { capture_source: 'gallery' },
    });

    const row = await photoRow(photo.id);
    assert.equal(row.gps_lat, null);
    assert.equal(row.captured_at, null);
    assert.equal(row.capture_source, 'gallery');
  });

  it('validates the fields', async () => {
    const listing = await newListing();
    const camera = { capture_source: 'camera' };

    for (const [fields, field] of [
      [{}, 'capture_source'],
      [{ capture_source: 'satellite' }, 'capture_source'],
      [{ ...camera, captured_at: '2027-01-10 08:30' }, 'captured_at'],
      [{ ...camera, gps_lat: '23.8' }, 'gps_lng'],
      [{ ...camera, gps_lng: '90.4' }, 'gps_lat'],
      [{ ...camera, gps_lat: '91', gps_lng: '90' }, 'gps_lat'],
      [{ ...camera, gps_lat: '23', gps_lng: '1e2' }, 'gps_lng'],
    ]) {
      const res = await uploadPhoto(owner, listing.id, { fields });

      assert.equal(res.status, 422, JSON.stringify(fields));
      assert.ok(
        res.body.errors.some((error) => error.field === field),
        JSON.stringify(res.body.errors),
      );
    }
    assert.equal((await uploadPhoto(owner, 'not-a-uuid')).status, 422);
    assert.equal(imageStore.uploads.length, 0);
  });

  it('refuses a bad file signature, a large file, no file and a wrong field', async () => {
    const listing = await newListing();

    for (const file of [Buffer.from('GIF89a not really a png'), png(rules.max_bytes + 1), null]) {
      const res = await uploadPhoto(owner, listing.id, { file });

      assert.equal(res.status, 422);
      assert.equal(res.body.errors[0].field, 'photo');
    }
    const wrongField = await uploadPhoto(owner, listing.id, { fileField: 'image' });
    assert.equal(wrongField.status, 400);
    assert.equal(wrongField.body.code, 'UPLOAD_REJECTED');
    assert.equal(imageStore.uploads.length, 0);
    assert.equal(await photoCount(listing.id), 0);
  });

  it('keeps the draft when an upload fails, so it can be retried (FR-10d, FR-10e)', async () => {
    const listing = await newListing();
    imageStore.onUpload = () => {
      throw new Error('test_network down');
    };

    const failed = await uploadPhoto(owner, listing.id);

    assert.equal(failed.status, 502);
    assert.equal(failed.body.code, 'UPLOAD_FAILED');
    assert.equal(await photoCount(listing.id), 0);
    assert.equal((await revisionRows(listing.id)).length, 1);
    imageStore.onUpload = null;
    assert.equal((await uploadPhoto(owner, listing.id)).status, 201);
  });

  it('deletes the asset when the database write fails', async () => {
    const listing = await newListing();
    // The listing is archived while the file is on its way.
    imageStore.onUpload = () =>
      query(`UPDATE listings SET status = 'archived' WHERE id = $1`, [listing.id]);

    const res = await uploadPhoto(owner, listing.id);

    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'LISTING_NOT_EDITABLE');
    assert.equal(imageStore.uploads.length, 1);
    assert.deepEqual(imageStore.kept(), []);
    assert.equal(await photoCount(listing.id), 0);
  });

  it('never goes over the maximum when uploads run in parallel (FR-10f)', async () => {
    const listing = await newListing();
    const [revision] = await revisionRows(listing.id);
    await insertPhotos(listing.id, revision.id, rules.max_count - 1);
    // All three pass the early check before any of them writes.
    const waiting = [];
    imageStore.onUpload = () =>
      new Promise((resolve) => {
        waiting.push(resolve);
        if (waiting.length === 3) {
          waiting.forEach((release) => release());
        }
      });

    const results = await Promise.all([1, 2, 3].map(() => uploadPhoto(owner, listing.id)));

    assert.deepEqual(results.map((res) => res.status).sort(), [201, 409, 409]);
    assert.ok(
      results
        .filter((res) => res.status === 409)
        .every((res) => res.body.code === 'PHOTO_LIMIT_REACHED'),
    );
    assert.equal(await photoCount(listing.id), rules.max_count);
    assert.equal((await revisionPhotoIds(revision.id)).length, rules.max_count);
    assert.equal(imageStore.kept().length, 1);

    imageStore.reset();
    assert.equal((await uploadPhoto(owner, listing.id)).status, 409);
    assert.equal(imageStore.uploads.length, 0);
  });

  it('edits a new draft of a live listing and leaves the live version alone (FR-12b)', async () => {
    const listing = await newListing();
    const first = await addPhoto(owner, listing.id);
    await makeLive(listing.id);
    const live = (await listingRow(listing.id)).live_revision_id;

    const second = await addPhoto(owner, listing.id);

    assert.equal((await listingRow(listing.id)).status, 'live');
    assert.equal((await listingRow(listing.id)).live_revision_id, live);
    assert.deepEqual(await revisionPhotoIds(live), [first.id]);
    const [, draft] = await revisionRows(listing.id);
    assert.equal(draft.status, 'draft');
    assert.deepEqual(await revisionPhotoIds(draft.id), [first.id, second.id]);
  });

  it('withdraws a waiting submission when a photo is added', async () => {
    const listing = await newListing();
    await addPhoto(owner, listing.id);
    await submitListing(owner, listing.id);

    await addPhoto(owner, listing.id);

    const row = await listingRow(listing.id);
    assert.equal(row.status, 'draft');
    assert.equal(row.pending_revision_id, null);
    assert.deepEqual(
      (await revisionRows(listing.id)).map((revision) => revision.status),
      ['superseded', 'draft'],
    );
  });
});

describe('FR-11 automated image check', () => {
  it('saves "failed" and never an error when the check throws or times out', async () => {
    const listing = await newListing();

    setImageChecker(async () => {
      throw new Error('test_service unavailable');
    });
    const thrown = await uploadPhoto(owner, listing.id);
    setImageChecker(() => new Promise(() => {}), { timeout: 50 });
    const timedOut = await uploadPhoto(owner, listing.id);
    setImageChecker(answers('banana'));
    const nonsense = await uploadPhoto(owner, listing.id);

    for (const res of [thrown, timedOut, nonsense]) {
      assert.equal(res.status, 201);
      assert.equal(res.body.payload.ai_result, 'failed');
    }
  });

  it('checks again against the new crop name (FR-11c)', async () => {
    const listing = await newListing();
    const photo = await addPhoto(owner, listing.id);
    const before = (await photoRow(photo.id)).ai_crop_name_checked;
    await as(owner, 'patch', `/listings/${listing.id}/content`).send({
      crop_id: ids.other_crop_id,
    });
    const seen = [];
    setImageChecker(async (input) => {
      seen.push(input);
      return { result: 'mismatch' };
    });

    const res = await as(owner, 'post', `/listings/${listing.id}/photos/${photo.id}/recheck`);

    assert.equal(res.status, 200);
    assert.equal(res.body.payload.ai_result, 'mismatch');
    assert.notEqual(res.body.payload.ai_crop_name_checked, before);
    assert.equal(seen[0].cropName, res.body.payload.ai_crop_name_checked);
    assert.equal(seen[0].url, photo.url);
  });

  it('sends a doubtful photo to review, but not a matching one', async () => {
    const listing = await newListing();
    const doubtful = await addPhoto(owner, listing.id);
    setImageChecker(answers('match'));
    const matching = await addPhoto(owner, listing.id);
    const send = (photoId) =>
      as(owner, 'post', `/listings/${listing.id}/photos/${photoId}/send-to-review`);

    const sent = await send(doubtful.id);
    const refused = await send(matching.id);

    assert.equal(sent.status, 200);
    assert.equal(sent.body.payload.farmer_sent_to_review, true);
    assert.equal((await photoRow(doubtful.id)).farmer_sent_to_review, true);
    assert.equal(refused.status, 409);
    assert.equal(refused.body.code, 'PHOTO_NOT_FLAGGED');
  });
});

describe('FR-9b photo order and removal', () => {
  it('reorders the photos of a draft', async () => {
    const listing = await newListing();
    const first = await addPhoto(owner, listing.id);
    const second = await addPhoto(owner, listing.id);
    const [revision] = await revisionRows(listing.id);
    const order = (photoIds) =>
      as(owner, 'put', `/listings/${listing.id}/photos/order`).send({ photo_ids: photoIds });

    const res = await order([second.id, first.id]);

    assert.equal(res.status, 200);
    assert.deepEqual(await revisionPhotoIds(revision.id), [second.id, first.id]);
    for (const bad of [[first.id], [first.id, first.id], [first.id, randomUUID()], [], ['x']]) {
      assert.equal((await order(bad)).status, 422, JSON.stringify(bad));
    }
    assert.deepEqual(await revisionPhotoIds(revision.id), [second.id, first.id]);

    await makeLive(listing.id);
    const live = await order([first.id, second.id]);
    assert.equal(live.status, 409);
    assert.equal(live.body.code, 'NO_DRAFT_REVISION');
  });

  it('unlinks a photo, keeps its row and closes the gap in positions', async () => {
    const listing = await newListing();
    const photos = [];
    for (let i = 0; i < 3; i += 1) {
      photos.push(await addPhoto(owner, listing.id));
    }
    const [revision] = await revisionRows(listing.id);

    const res = await as(owner, 'delete', `/listings/${listing.id}/photos/${photos[0].id}`);

    assert.equal(res.status, 200);
    assert.deepEqual(
      res.body.payload.latest_revision.photos.map((photo) => [photo.id, photo.position]),
      [
        [photos[1].id, 1],
        [photos[2].id, 2],
      ],
    );
    assert.deepEqual(await revisionPhotoIds(revision.id), [photos[1].id, photos[2].id]);
    assert.ok(await photoRow(photos[0].id));
    assert.equal(imageStore.destroyed.length, 0);

    const again = await as(owner, 'delete', `/listings/${listing.id}/photos/${photos[0].id}`);
    assert.equal(again.status, 404);
  });

  it('removes a photo of a live listing only from a new draft', async () => {
    const listing = await newListing();
    const photo = await addPhoto(owner, listing.id);
    await makeLive(listing.id);
    const live = (await listingRow(listing.id)).live_revision_id;

    const res = await as(owner, 'delete', `/listings/${listing.id}/photos/${photo.id}`);

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.payload.latest_revision.photos, []);
    assert.deepEqual(await revisionPhotoIds(live), [photo.id]);
    assert.equal((await listingRow(listing.id)).status, 'live');
  });

  it('refuses every change to an archived listing', async () => {
    const listing = await newListing();
    const photo = await addPhoto(owner, listing.id);
    await as(owner, 'post', `/listings/${listing.id}/archive`);

    assert.equal((await uploadPhoto(owner, listing.id)).status, 409);
    for (const [method, path, body] of idRequests(listing.id, photo.id)) {
      const res = await as(owner, method, path).send(body);

      assert.equal(res.status, 409, `${method} ${path}`);
      assert.equal(res.body.code, 'LISTING_NOT_EDITABLE');
    }
  });
});

describe('FR-8b submission', () => {
  const submit = (listingId) => as(owner, 'post', `/listings/${listingId}/submit`);
  const summaryOf = async (listingId) => (await detail(listingId)).latest_revision.ai_check_summary;

  it('needs at least one photo (FR-10f)', async () => {
    const listing = await newListing();

    const res = await submit(listing.id);

    assert.equal(res.status, 422);
    assert.equal(res.body.errors[0].field, 'photos');
    assert.equal((await listingRow(listing.id)).status, 'draft');
  });

  it('waits for approval and cannot be sent twice', async () => {
    const listing = await newListing();
    await addPhoto(owner, listing.id);

    const res = await submit(listing.id);

    assert.equal(res.status, 200);
    assert.equal(res.body.payload.status, 'pending_approval');
    assert.equal(res.body.payload.latest_revision.status, 'pending');
    assert.ok(res.body.payload.latest_revision.submitted_at);
    const row = await listingRow(listing.id);
    assert.equal(row.pending_revision_id, res.body.payload.latest_revision.id);
    assert.equal(row.live_revision_id, null);
    assert.equal(await summaryOf(listing.id), 'flagged');

    const again = await submit(listing.id);
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'NO_DRAFT_REVISION');
  });

  it('marks a failed check without blocking, and updates it after a recheck (FR-11f)', async () => {
    const listing = await newListing();
    setImageChecker(async () => {
      throw new Error('test_service unavailable');
    });
    const photo = await addPhoto(owner, listing.id);

    assert.equal((await submit(listing.id)).status, 200);
    assert.equal(await summaryOf(listing.id), 'check_failed');

    setImageChecker(answers('match'));
    await as(owner, 'post', `/listings/${listing.id}/photos/${photo.id}/recheck`);
    assert.equal(await summaryOf(listing.id), 'ok');
  });

  it('flags a match that was made against another crop', async () => {
    const listing = await newListing();
    setImageChecker(answers('match'));
    await addPhoto(owner, listing.id);
    await as(owner, 'patch', `/listings/${listing.id}/content`).send({
      crop_id: ids.other_crop_id,
    });

    await submit(listing.id);

    assert.equal(await summaryOf(listing.id), 'flagged');
  });

  it('keeps a live listing live while its edit waits (FR-12b)', async () => {
    const listing = await newListing();
    await addPhoto(owner, listing.id);
    await makeLive(listing.id);
    const live = (await listingRow(listing.id)).live_revision_id;
    await as(owner, 'patch', `/listings/${listing.id}/content`).send({
      variety: testName('variety'),
    });

    const res = await submit(listing.id);

    assert.equal(res.status, 200);
    const row = await listingRow(listing.id);
    assert.equal(row.status, 'live');
    assert.equal(row.live_revision_id, live);
    assert.notEqual(row.pending_revision_id, null);
  });
});
