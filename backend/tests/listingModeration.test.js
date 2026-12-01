// FR-12, FR-36b, FR-36d, FR-36h, FR-37a. Cloudinary and the AI check are stubbed. Audit entries are
// append-only, so the administrators who write them are retired, not deleted.
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, closePool, createCleanup, testName } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as, createUpazila, DHAKA } from './helpers/data.js';
import { createAdmin, REASON, retireTestAccounts } from './helpers/staff.js';
import {
  createFarmer,
  createListing,
  listingBody,
  listingRow,
  removeListings,
  revisionRows,
  seedIds,
} from './helpers/listings.js';
import { addPhoto, photoRow, submitListing } from './helpers/photos.js';
import { imageStore } from './helpers/uploads.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { setImageChecker } from '../src/services/aiCheckService.js';

const cleanup = createCleanup();
const farmers = [];
let ids;
let upazila;
let farmer;
let admin;
let secondAdmin;
let otherAdmin;

// A listing with one photo, waiting for review.
const submitted = async () => {
  const listing = await createListing(farmer, listingBody(ids, upazila));
  const photo = await addPhoto(farmer, listing.id);
  const { latest_revision: revision } = await submitListing(farmer, listing.id);
  return { id: listing.id, photoId: photo.id, revisionId: revision.id };
};

const approve = (revisionId, user = admin) =>
  as(user, 'post', `/admin/listing-revisions/${revisionId}/approve`);

const approved = async () => {
  const listing = await submitted();
  const res = await approve(listing.revisionId);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return listing;
};

// Edits reviewed content and submits it again; returns the new revision's id.
const resubmit = async (listingId, variety = testName('variety')) => {
  await as(farmer, 'patch', `/listings/${listingId}/content`).send({ variety });
  return (await submitListing(farmer, listingId)).latest_revision.id;
};

const decide = (photoId, body, user = admin) =>
  as(user, 'post', `/admin/listing-photos/${photoId}/decision`).send(body);

const statusOf = async (revisionId) => {
  const [row] = await query(
    'SELECT status, review_reason, reviewed_by FROM listing_revisions WHERE id = $1',
    [revisionId],
  );
  return row;
};

const auditRows = (entityType, entityId) =>
  query(
    `SELECT actor_id, action, reason, old_values, new_values
       FROM audit_entries WHERE entity_type = $1 AND entity_id = $2 ORDER BY id`,
    [entityType, entityId],
  );

const notificationsFor = async (listingId) => {
  const rows = await query(
    `SELECT type FROM notifications
      WHERE user_id = $1 AND entity_type = 'listing' AND entity_id = $2 ORDER BY id`,
    [farmer.id, listingId],
  );
  return rows.map((row) => row.type);
};

// The queues are shared with whatever else is in the database, so every page is read.
const allItems = async (path) => {
  const items = [];
  for (let page = 1; ; page += 1) {
    const separator = path.includes('?') ? '&' : '?';
    const res = await as(admin, 'get', `${path}${separator}limit=100&page=${page}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    items.push(...res.body.payload.items);
    if (page >= res.body.payload.pagination.total_pages) {
      return items;
    }
  }
};

const flaggedIds = async () => (await allItems('/admin/flagged-images')).map((item) => item.id);

before(async () => {
  await retireTestAccounts();
  ids = await seedIds();
  upazila = await createUpazila(cleanup, DHAKA);
  farmer = await createFarmer(upazila, { cleanup });
  farmers.push(farmer.id);
  admin = await createAdmin(['listing_moderation']);
  secondAdmin = await createAdmin(['listing_moderation']);
  otherAdmin = await createAdmin(['approvals']);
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

const endpoints = (id) => [
  ['get', '/admin/listings'],
  ['get', `/admin/listings/${id}`],
  ['post', `/admin/listings/${id}/remove`, { reason: REASON }],
  ['post', `/admin/listing-revisions/${id}/approve`],
  ['post', `/admin/listing-revisions/${id}/reject`, { reason: REASON }],
  ['post', `/admin/listing-revisions/${id}/request-changes`, { reason: REASON }],
  ['get', '/admin/flagged-images'],
  ['post', `/admin/listing-photos/${id}/decision`, { decision: 'approved' }],
];

describe('FR-36d who may moderate', () => {
  it('needs an administrator with the listing_moderation permission', async () => {
    const listing = await submitted();
    const before = await listingRow(listing.id);

    for (const [method, path, body] of [
      ...endpoints(listing.id),
      ...endpoints(listing.revisionId),
      ...endpoints(listing.photoId),
    ]) {
      assert.equal((await api()[method](`/api/v1${path}`)).status, 401, `${method} ${path}`);
      for (const user of [farmer, otherAdmin]) {
        const res = await as(user, method, path).send(body);

        assert.equal(res.status, 403, `${method} ${path}`);
      }
    }
    assert.deepEqual(await listingRow(listing.id), before);
    assert.equal((await photoRow(listing.photoId)).admin_image_decision, null);
  });

  it('answers 404 for ids that do not exist', async () => {
    for (const [method, path, body] of endpoints(randomUUID())) {
      if (path === '/admin/listings' || path === '/admin/flagged-images') {
        continue;
      }
      const res = await as(admin, method, path).send(body);

      assert.equal(res.status, 404, `${method} ${path}`);
    }
  });

  it('validates ids, filters, reasons and decisions', async () => {
    const id = randomUUID();
    const requests = [
      ['get', '/admin/listings?status=sleeping'],
      ['get', '/admin/listings?has_pending_revision=yes'],
      ['get', '/admin/listings?limit=101'],
      ['get', '/admin/listings/not-a-uuid'],
      ['get', '/admin/flagged-images?page=0'],
      ['post', '/admin/listing-revisions/not-a-uuid/approve'],
      ['post', `/admin/listings/${id}/remove`, {}],
      ['post', `/admin/listing-revisions/${id}/reject`, {}],
      ['post', `/admin/listing-revisions/${id}/request-changes`, { reason: '  ' }],
      ['post', `/admin/listing-photos/${id}/decision`, {}],
      ['post', `/admin/listing-photos/${id}/decision`, { decision: 'deleted', reason: REASON }],
      ['post', `/admin/listing-photos/${id}/decision`, { decision: 'rejected' }],
      ['post', `/admin/listing-photos/${id}/decision`, { decision: 'replacement_required' }],
    ];
    for (const [method, path, body] of requests) {
      const res = await as(admin, method, path).send(body);

      assert.equal(res.status, 422, `${method} ${path} ${JSON.stringify(body)}`);
    }
  });
});

describe('FR-12a review queue', () => {
  it('lists waiting listings and shows missing GPS and the automated result', async () => {
    const listing = await submitted();

    const queue = await allItems('/admin/listings?status=pending_approval&has_pending_revision=true');
    const item = queue.find((row) => row.id === listing.id);
    const res = await as(admin, 'get', `/admin/listings/${listing.id}`);

    assert.equal(item.pending_revision_id, listing.revisionId);
    assert.equal(item.ai_check_summary, 'flagged');
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.farmer_id, farmer.id);
    assert.equal(res.body.payload.live_revision, null);
    const [photo] = res.body.payload.latest_revision.photos;
    assert.equal(photo.gps_missing, true);
    assert.equal(photo.ai_result, 'uncertain');
    assert.equal(photo.ai_check_automated, true);
    assert.ok(photo.url);
    assert.equal(photo.storage_key, undefined);

    const done = await allItems('/admin/listings?has_pending_revision=false');
    assert.ok(!done.some((row) => row.id === listing.id));
  });
});

describe('FR-12 approval', () => {
  it('publishes the version, with its audit entry and notification', async () => {
    const listing = await submitted();

    const res = await approve(listing.revisionId);

    assert.equal(res.status, 200);
    assert.equal(res.body.payload.status, 'live');
    assert.equal(res.body.payload.live_revision.id, listing.revisionId);
    assert.ok(res.body.payload.published_at);
    const row = await listingRow(listing.id);
    assert.equal(row.live_revision_id, listing.revisionId);
    assert.equal(row.pending_revision_id, null);
    assert.equal(row.crop_id, ids.crop_id);
    const revision = await statusOf(listing.revisionId);
    assert.equal(revision.status, 'approved');
    assert.equal(revision.reviewed_by, admin.id);

    const [audit] = await auditRows('listing_revision', listing.revisionId);
    assert.equal(audit.actor_id, admin.id);
    assert.equal(audit.action, 'listing_revision.approve');
    assert.deepEqual(audit.old_values, { status: 'pending', listing_status: 'pending_approval' });
    assert.deepEqual(audit.new_values, { status: 'approved', listing_status: 'live' });
    assert.deepEqual(await notificationsFor(listing.id), ['listing.approved']);
  });

  it('needs a pending version', async () => {
    const draft = await createListing(farmer, listingBody(ids, upazila));
    const [draftRevision] = await revisionRows(draft.id);
    const listing = await submitted();
    const newer = await resubmit(listing.id);

    for (const revisionId of [draftRevision.id, listing.revisionId]) {
      const res = await approve(revisionId);

      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'REVISION_NOT_PENDING');
    }
    assert.equal((await listingRow(draft.id)).status, 'draft');
    assert.equal((await listingRow(listing.id)).live_revision_id, null);

    assert.equal((await approve(newer)).status, 200);
    assert.equal((await approve(newer)).status, 409);
    assert.equal((await auditRows('listing_revision', newer)).length, 1);
  });

  it('approves once when two administrators decide at the same moment', async () => {
    const listing = await submitted();

    const results = await Promise.all([
      approve(listing.revisionId, admin),
      approve(listing.revisionId, secondAdmin),
    ]);

    assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
    assert.equal((await auditRows('listing_revision', listing.revisionId)).length, 1);
    assert.deepEqual(await notificationsFor(listing.id), ['listing.approved']);
  });

  it('keeps the old version live until the edit is approved (FR-12b)', async () => {
    const listing = await approved();
    const newer = await resubmit(listing.id);

    let row = await listingRow(listing.id);
    assert.equal(row.status, 'live');
    assert.equal(row.live_revision_id, listing.revisionId);

    assert.equal((await approve(newer)).status, 200);

    row = await listingRow(listing.id);
    assert.equal(row.status, 'live');
    assert.equal(row.live_revision_id, newer);
    assert.equal((await statusOf(listing.revisionId)).status, 'superseded');
  });

  it('does not unpause a paused listing (FR-8c)', async () => {
    const listing = await approved();
    await as(farmer, 'post', `/listings/${listing.id}/pause`);
    const newer = await resubmit(listing.id);
    assert.equal((await listingRow(listing.id)).status, 'paused');

    const res = await approve(newer);

    assert.equal(res.status, 200);
    assert.equal(res.body.payload.status, 'paused');
    const row = await listingRow(listing.id);
    assert.equal(row.status, 'paused');
    assert.equal(row.live_revision_id, newer);
    await as(farmer, 'post', `/listings/${listing.id}/resume`);
    assert.equal((await listingRow(listing.id)).status, 'live');
  });

  it('cannot bring back an archived listing', async () => {
    const listing = await submitted();
    await as(farmer, 'post', `/listings/${listing.id}/archive`);

    const res = await approve(listing.revisionId);

    assert.equal(res.status, 409);
    assert.equal((await listingRow(listing.id)).status, 'archived');
  });
});

describe('FR-12c reject and request changes', () => {
  for (const [path, status, type] of [
    ['reject', 'rejected', 'listing.rejected'],
    ['request-changes', 'changes_requested', 'listing.changes_requested'],
  ]) {
    const send = (revisionId) =>
      as(admin, 'post', `/admin/listing-revisions/${revisionId}/${path}`).send({ reason: REASON });

    it(`${path}: a new listing takes the outcome and can be sent again`, async () => {
      const listing = await submitted();

      const res = await send(listing.revisionId);

      assert.equal(res.status, 200);
      assert.equal(res.body.payload.status, status);
      assert.equal(res.body.payload.pending_revision_id, null);
      assert.deepEqual(await statusOf(listing.revisionId), {
        status,
        review_reason: REASON,
        reviewed_by: admin.id,
      });
      const [audit] = await auditRows('listing_revision', listing.revisionId);
      assert.equal(audit.reason, REASON);
      assert.deepEqual(await notificationsFor(listing.id), [type]);
      assert.equal((await send(listing.revisionId)).status, 409);

      const newer = await resubmit(listing.id);
      assert.equal((await listingRow(listing.id)).status, 'pending_approval');
      assert.equal((await approve(newer)).status, 200);
      assert.equal((await listingRow(listing.id)).status, 'live');
    });

    it(`${path}: a live version stays live`, async () => {
      const listing = await approved();
      const newer = await resubmit(listing.id);

      assert.equal((await send(newer)).status, 200);

      const row = await listingRow(listing.id);
      assert.equal(row.status, 'live');
      assert.equal(row.live_revision_id, listing.revisionId);
      assert.equal(row.pending_revision_id, null);
      assert.equal((await statusOf(listing.revisionId)).status, 'approved');
    });
  }
});

describe('FR-36d remove', () => {
  it('hides the listing for good and drops what was waiting', async () => {
    const listing = await approved();
    const newer = await resubmit(listing.id);
    const remove = () =>
      as(admin, 'post', `/admin/listings/${listing.id}/remove`).send({ reason: REASON });

    const res = await remove();

    assert.equal(res.status, 200);
    assert.equal(res.body.payload.status, 'removed');
    assert.equal(res.body.payload.admin_note, REASON);
    assert.equal(res.body.payload.pending_revision_id, null);
    assert.equal((await statusOf(newer)).status, 'superseded');
    assert.equal((await approve(newer)).status, 409);
    assert.equal((await remove()).status, 409);
    const [audit] = await auditRows('listing', listing.id);
    assert.equal(audit.action, 'listing.remove');
    assert.equal(audit.reason, REASON);
    assert.deepEqual(await notificationsFor(listing.id), ['listing.approved', 'listing.removed']);
    const edit = await as(farmer, 'patch', `/listings/${listing.id}/content`).send({
      variety: testName('variety'),
    });
    assert.equal(edit.status, 409);
  });
});

describe('FR-11d flagged images', () => {
  it('queues doubtful and farmer-sent photos that are still in use', async () => {
    const listing = await createListing(farmer, listingBody(ids, upazila));
    const uncertain = await addPhoto(farmer, listing.id);
    setImageChecker(async () => ({ result: 'match' }));
    const matching = await addPhoto(farmer, listing.id);
    setImageChecker();
    const removed = await addPhoto(farmer, listing.id);
    await as(farmer, 'delete', `/listings/${listing.id}/photos/${removed.id}`);
    const archived = await submitted();
    await as(farmer, 'post', `/listings/${archived.id}/archive`);

    const queue = await allItems('/admin/flagged-images');
    const item = queue.find((row) => row.id === uncertain.id);

    assert.equal(item.listing_id, listing.id);
    assert.equal(item.ai_result, 'uncertain');
    assert.equal(item.ai_check_automated, true);
    assert.equal(item.gps_missing, true);
    assert.ok(item.url);
    assert.equal(item.storage_key, undefined);
    const found = queue.map((row) => row.id);
    assert.ok(!found.includes(matching.id));
    assert.ok(!found.includes(removed.id));
    assert.ok(!found.includes(archived.photoId));
  });
});

describe('FR-36b photo decisions', () => {
  it('records an approval once and takes the photo out of the queue', async () => {
    const listing = await submitted();

    const res = await decide(listing.photoId, { decision: 'approved' });

    assert.equal(res.status, 200);
    assert.equal(res.body.payload.listing_status, 'pending_approval');
    assert.equal((await photoRow(listing.photoId)).admin_image_decision, 'approved');
    assert.ok(!(await flaggedIds()).includes(listing.photoId));
    const again = await decide(listing.photoId, { decision: 'rejected', reason: REASON });
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'PHOTO_ALREADY_DECIDED');
    const [audit] = await auditRows('listing_photo', listing.photoId);
    assert.equal(audit.action, 'listing_photo.decide');
    assert.deepEqual(await notificationsFor(listing.id), ['listing.photo_approved']);
  });

  it('sends a waiting version back until the photo is replaced', async () => {
    const listing = await submitted();

    const res = await decide(listing.photoId, {
      decision: 'replacement_required',
      reason: REASON,
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.payload.listing_status, 'changes_requested');
    assert.equal((await statusOf(listing.revisionId)).status, 'changes_requested');
    assert.equal((await approve(listing.revisionId)).status, 409);

    // A new draft still carries the refused photo, so it cannot be submitted yet.
    await as(farmer, 'patch', `/listings/${listing.id}/content`).send({
      variety: testName('variety'),
    });
    const blocked = await as(farmer, 'post', `/listings/${listing.id}/submit`);
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.code, 'PHOTO_REPLACEMENT_REQUIRED');

    await addPhoto(farmer, listing.id);
    await as(farmer, 'delete', `/listings/${listing.id}/photos/${listing.photoId}`);
    const { latest_revision: newer } = await submitListing(farmer, listing.id);
    assert.equal((await approve(newer.id)).status, 200);
  });

  it('leaves a live version live when a replacement is required', async () => {
    const listing = await approved();

    const res = await decide(listing.photoId, {
      decision: 'replacement_required',
      reason: REASON,
    });

    assert.equal(res.body.payload.listing_status, 'live');
    assert.equal((await listingRow(listing.id)).live_revision_id, listing.revisionId);
    assert.equal((await statusOf(listing.revisionId)).status, 'approved');
  });

  it('rejects the whole listing, live and waiting versions included', async () => {
    const listing = await approved();
    const newer = await resubmit(listing.id);

    const res = await decide(listing.photoId, { decision: 'rejected', reason: REASON });

    assert.equal(res.status, 200);
    assert.equal(res.body.payload.listing_status, 'rejected');
    const row = await listingRow(listing.id);
    assert.equal(row.status, 'rejected');
    assert.equal(row.live_revision_id, null);
    assert.equal(row.pending_revision_id, null);
    assert.equal((await statusOf(listing.revisionId)).status, 'rejected');
    assert.equal((await statusOf(newer)).status, 'rejected');
    assert.equal((await approve(newer)).status, 409);
  });

  // An approved listing with an edit that adds a photo the live version does not have.
  const editedWithNewPhoto = async () => {
    const listing = await approved();
    const added = await addPhoto(farmer, listing.id);
    const [, edit] = await revisionRows(listing.id);
    return { ...listing, addedId: added.id, editId: edit.id };
  };

  const reject = (photoId) => decide(photoId, { decision: 'rejected', reason: REASON });

  const assertOnlyEditRejected = async (listing, res, status) => {
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.payload.listing_status, status);
    const row = await listingRow(listing.id);
    assert.equal(row.status, status);
    assert.equal(row.live_revision_id, listing.revisionId);
    assert.equal(row.pending_revision_id, null);
    assert.equal((await statusOf(listing.revisionId)).status, 'approved');
    assert.deepEqual(await statusOf(listing.editId), {
      status: 'rejected',
      review_reason: REASON,
      reviewed_by: admin.id,
    });
    assert.equal((await photoRow(listing.addedId)).admin_image_decision, 'rejected');
    const [audit] = await auditRows('listing_photo', listing.addedId);
    assert.equal(audit.new_values.rejected_revision_id, listing.editId);
  };

  it('rejects only the waiting edit when the live version does not use the photo', async () => {
    const listing = await editedWithNewPhoto();
    await submitListing(farmer, listing.id);

    const res = await reject(listing.addedId);

    await assertOnlyEditRejected(listing, res, 'live');
    assert.equal((await approve(listing.editId)).status, 409);
  });

  it('rejects only the draft edit, and the photo cannot be submitted again', async () => {
    const listing = await editedWithNewPhoto();
    await as(farmer, 'post', `/listings/${listing.id}/pause`);

    const res = await reject(listing.addedId);

    await assertOnlyEditRejected(listing, res, 'paused');
    await as(farmer, 'patch', `/listings/${listing.id}/content`).send({
      variety: testName('variety'),
    });
    const blocked = await as(farmer, 'post', `/listings/${listing.id}/submit`);
    assert.equal(blocked.body.code, 'PHOTO_REPLACEMENT_REQUIRED');
    await as(farmer, 'delete', `/listings/${listing.id}/photos/${listing.addedId}`);
    const { latest_revision: newer } = await submitListing(farmer, listing.id);
    assert.equal((await approve(newer.id)).status, 200);
  });

  it('rejects a listing that was never approved', async () => {
    const listing = await submitted();

    const res = await reject(listing.photoId);

    assert.equal(res.body.payload.listing_status, 'rejected');
    assert.equal((await listingRow(listing.id)).pending_revision_id, null);
    assert.equal((await statusOf(listing.revisionId)).status, 'rejected');
  });

  it('refuses a photo the farmer has removed and a closed listing', async () => {
    const listing = await createListing(farmer, listingBody(ids, upazila));
    const removed = await addPhoto(farmer, listing.id);
    await as(farmer, 'delete', `/listings/${listing.id}/photos/${removed.id}`);
    const archived = await submitted();
    await as(farmer, 'post', `/listings/${archived.id}/archive`);

    const unused = await decide(removed.id, { decision: 'approved' });
    const closed = await decide(archived.photoId, { decision: 'approved' });

    assert.equal(unused.body.code, 'PHOTO_NOT_IN_USE');
    assert.equal(closed.body.code, 'LISTING_NOT_EDITABLE');
    assert.equal((await photoRow(removed.id)).admin_image_decision, null);
  });
});
