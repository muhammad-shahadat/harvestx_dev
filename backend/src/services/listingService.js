import createHttpError from 'http-errors';
import { UNUSABLE_PHOTO_DECISIONS } from '../config/listings.js';
import {
  adjustListingStock,
  archiveListing,
  changeListingStatus,
  clearPendingRevision,
  copyRevisionChildren,
  findLatestRevision,
  findListingById,
  findRevisionById,
  hasSubmittedRevision,
  insertListing,
  insertRevision,
  lockListingById,
  replaceRevisionPackaging,
  supersedePendingRevisions,
  updateDraftRevision,
  updateListing,
} from '../models/listingModel.js';
import { findUploadLimits } from '../models/businessSettingModel.js';
import { setPendingRevision, submitRevision } from '../models/listingPhotoModel.js';
import { insertMaskingEvent } from '../models/maskingEventModel.js';
import { isActiveCrop, isActiveUnit } from '../models/masterDataModel.js';
import { findFarmerProfile } from '../models/profileModel.js';
import { insertManualMovement, insertMovementToQuantity } from '../models/stockMovementModel.js';
import { maskFields } from '../utils/mask.js';
import { requireMatchingUpazila } from './addressService.js';
import { presentRevision } from './listingPhotoView.js';

// All public: buyers see these once the listing is approved (FR-14c).
const MASKED_FIELDS = ['variety', 'description', 'pickup_area'];
export const CLOSED = ['archived', 'removed'];

const notFound = () => createHttpError(404, 'Listing not found', { code: 'LISTING_NOT_FOUND' });
const conflict = (code, message) => createHttpError(409, message, { code });
const notEditable = () => conflict('LISTING_NOT_EDITABLE', 'This listing can no longer be changed');
const invalidField = (field, message) =>
  createHttpError(422, 'Validation failed', {
    code: 'VALIDATION_FAILED',
    errors: [{ field, message }],
  });

export const requireOwnListing = async (client, farmerId, listingId) => {
  const listing = await findListingById(client, farmerId, listingId);
  if (!listing) {
    throw notFound();
  }
  return listing;
};

// Every change to one listing queues on its row lock.
const lockListing = async (client, farmerId, listingId) => {
  const listing = await lockListingById(client, farmerId, listingId);
  if (!listing) {
    throw notFound();
  }
  return listing;
};

export const requireOpenListing = (listing) => {
  if (CLOSED.includes(listing.status)) {
    throw notEditable();
  }
  return listing;
};

export const lockEditableListing = async (client, farmerId, listingId) =>
  requireOpenListing(await lockListing(client, farmerId, listingId));

// FR-12b: reviewed content changes only in a draft, so the live version stays visible. Returns the
// draft's id, making one from the newest version if needed. The caller holds the listing lock.
export const openDraftRevision = async (client, farmerId, listingId) => {
  const latest = await findLatestRevision(client, farmerId, listingId);
  if (latest.status === 'draft') {
    return latest.id;
  }
  // An administrator must never approve a version the farmer has already replaced.
  if (await supersedePendingRevisions(client, farmerId, listingId)) {
    await clearPendingRevision(client, farmerId, listingId);
  }
  const revisionId = await insertRevision(client, farmerId, listingId, latest);
  await copyRevisionChildren(client, farmerId, latest.id, revisionId);
  return revisionId;
};

const requireCrop = async (client, cropId) => {
  if (!(await isActiveCrop(client, cropId))) {
    throw invalidField('crop_id', 'This crop is not available');
  }
};

const requireUnit = async (client, unitId) => {
  if (!(await isActiveUnit(client, unitId))) {
    throw invalidField('unit_id', 'This unit is not available');
  }
};

const recordMasking = async (client, farmerId, revisionId, kinds) => {
  if (kinds.length > 0) {
    await insertMaskingEvent(client, {
      userId: farmerId,
      context: 'listing_description',
      sourceId: revisionId,
      kinds,
    });
  }
};

// `latest_revision` is null when the live version is also the newest one.
export const getListingDetail = async (client, farmerId, listingId) => {
  const listing = await requireOwnListing(client, farmerId, listingId);
  const live = listing.live_revision_id
    ? await findRevisionById(client, farmerId, listingId, listing.live_revision_id)
    : null;
  const latest = await findLatestRevision(client, farmerId, listingId);
  return {
    ...listing,
    live_revision: presentRevision(live),
    latest_revision: latest && latest.id !== live?.id ? presentRevision(latest) : null,
  };
};

// FR-8a, FR-9. The draft exists before any upload, so a failed upload cannot lose it (FR-10e).
export const createListing = async (client, farmerId, input) => {
  if (!(await findFarmerProfile(client, farmerId))) {
    throw createHttpError(403, 'Only verified farmers can list crops', {
      code: 'FARMER_PROFILE_REQUIRED',
    });
  }
  await requireCrop(client, input.crop_id);
  await requireUnit(client, input.unit_id);
  await requireMatchingUpazila(client, input.upazila_id, input.district_id);

  const { data, maskedFields, kinds } = maskFields(input, MASKED_FIELDS);
  const listingId = await insertListing(client, farmerId, {
    ...data,
    asking_price: data.asking_price ?? null,
    farmer_grade: data.farmer_grade ?? null,
  });
  const revisionId = await insertRevision(client, farmerId, listingId, {
    ...data,
    variety: data.variety ?? null,
    description: data.description ?? null,
    pickup_area: data.pickup_area ?? null,
  });
  if (data.packaging?.length) {
    await replaceRevisionPackaging(client, farmerId, revisionId, data.packaging);
  }
  await recordMasking(client, farmerId, revisionId, kinds);
  return { listing: await getListingDetail(client, farmerId, listingId), maskedFields };
};

// FR-12b: operational fields apply at once, without re-approval.
export const changeListing = async (client, farmerId, listingId, changes) => {
  const listing = await lockEditableListing(client, farmerId, listingId);
  if (changes.unit_id !== undefined && changes.unit_id !== listing.unit_id) {
    // Quantities and prices already shown to others are stated in this unit.
    if (await hasSubmittedRevision(client, farmerId, listingId)) {
      throw conflict('LISTING_UNIT_FIXED', 'The unit cannot change after the listing is submitted');
    }
    await requireUnit(client, changes.unit_id);
  }
  if (changes.available_quantity !== undefined) {
    await insertMovementToQuantity(client, farmerId, listingId, changes.available_quantity);
  }
  await updateListing(client, farmerId, listingId, changes);
  return getListingDetail(client, farmerId, listingId);
};

// FR-12b: reviewed content changes only in a draft revision; the live one stays visible.
export const changeListingContent = async (client, farmerId, listingId, input) => {
  await lockEditableListing(client, farmerId, listingId);
  const latest = await findLatestRevision(client, farmerId, listingId);

  if (input.crop_id !== undefined) {
    await requireCrop(client, input.crop_id);
  }
  if (input.district_id !== undefined || input.upazila_id !== undefined) {
    await requireMatchingUpazila(
      client,
      input.upazila_id ?? latest.upazila_id,
      input.district_id ?? latest.district_id,
    );
  }

  const { data, maskedFields, kinds } = maskFields(input, MASKED_FIELDS);
  const revisionId = await openDraftRevision(client, farmerId, listingId);
  await updateDraftRevision(client, farmerId, revisionId, data);
  if (data.packaging !== undefined) {
    await replaceRevisionPackaging(client, farmerId, revisionId, data.packaging);
  }
  await recordMasking(client, farmerId, revisionId, kinds);
  return { listing: await getListingDetail(client, farmerId, listingId), maskedFields };
};

// FR-8b, FR-10f, FR-12a. A flagged or failed AI check does not block (FR-11f).
export const submitListing = async (client, farmerId, listingId) => {
  await lockEditableListing(client, farmerId, listingId);
  const latest = await findLatestRevision(client, farmerId, listingId);
  if (latest.status !== 'draft') {
    throw conflict('NO_DRAFT_REVISION', 'There is nothing new to submit');
  }
  const { maxCount } = await findUploadLimits(client);
  if (latest.photos.length < 1 || latest.photos.length > maxCount) {
    throw invalidField('photos', `A listing needs 1 to ${maxCount} photos`);
  }
  if (latest.photos.some((photo) => UNUSABLE_PHOTO_DECISIONS.includes(photo.admin_image_decision))) {
    throw conflict('PHOTO_REPLACEMENT_REQUIRED', 'Replace the photos the reviewer refused');
  }
  await submitRevision(client, farmerId, latest.id);
  await setPendingRevision(client, farmerId, listingId, latest.id);
  return getListingDetail(client, farmerId, listingId);
};

// FR-8c. Open orders are not touched.
const moveListing = async (client, farmerId, listingId, change) => {
  await lockListing(client, farmerId, listingId);
  if (!(await changeListingStatus(client, farmerId, listingId, change))) {
    throw conflict('INVALID_LISTING_STATE', `Only a ${change.from} listing can do this`);
  }
  return getListingDetail(client, farmerId, listingId);
};

export const pauseListing = (client, farmerId, listingId) =>
  moveListing(client, farmerId, listingId, { from: 'live', to: 'paused' });

export const resumeListing = (client, farmerId, listingId) =>
  moveListing(client, farmerId, listingId, { from: 'paused', to: 'live' });

// FR-8d.
export const closeListing = async (client, farmerId, listingId) => {
  await lockListing(client, farmerId, listingId);
  if (!(await archiveListing(client, farmerId, listingId))) {
    throw conflict('INVALID_LISTING_STATE', 'This listing is already archived or removed');
  }
  await supersedePendingRevisions(client, farmerId, listingId);
  return getListingDetail(client, farmerId, listingId);
};

// FR-9i.
export const adjustStock = async (client, farmerId, listingId, delta) => {
  if (!(await adjustListingStock(client, farmerId, listingId, delta))) {
    // Nothing was written; this only picks the right answer.
    const listing = await requireOwnListing(client, farmerId, listingId);
    if (CLOSED.includes(listing.status)) {
      throw notEditable();
    }
    throw delta.startsWith('-')
      ? conflict('INSUFFICIENT_STOCK', 'There is not that much stock')
      : conflict('STOCK_LIMIT_EXCEEDED', 'The quantity is too large');
  }
  const movement = await insertManualMovement(client, farmerId, listingId, delta);
  const listing = await requireOwnListing(client, farmerId, listingId);
  return {
    movement,
    available_quantity: listing.available_quantity,
    out_of_stock: listing.out_of_stock,
  };
};
