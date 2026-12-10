// FR-9b, FR-10, FR-11. Each function runs inside the caller's transaction; uploads and the AI
// check happen outside it.
import createHttpError from 'http-errors';
import { findUploadLimits } from '../models/businessSettingModel.js';
import { findLatestRevision } from '../models/listingModel.js';
import {
  appendRevisionPhoto,
  findPhotoById,
  insertListingPhoto,
  markPhotoSentToReview,
  refreshPendingAiSummary,
  replaceRevisionPhotos,
  updatePhotoCheck,
} from '../models/listingPhotoModel.js';
import {
  getListingDetail,
  lockEditableListing,
  openDraftRevision,
  requireOpenListing,
  requireOwnListing,
} from './listingService.js';
import { presentPhoto } from './listingPhotoView.js';
import { publicImageUrl } from './uploadService.js';

const conflict = (code, message) => createHttpError(409, message, { code });
const photoNotFound = () => createHttpError(404, 'Photo not found', { code: 'PHOTO_NOT_FOUND' });

const requireRoom = (count, maxCount) => {
  if (count >= maxCount) {
    throw conflict('PHOTO_LIMIT_REACHED', `A listing can have at most ${maxCount} photos`);
  }
};

// Only a photo the newest version still shows can be acted on. Ids are compared in lower case,
// as PostgreSQL writes them.
const requireLatestPhoto = (revision, photoId) => {
  const photo = revision.photos.find((item) => item.id === photoId.toLowerCase());
  if (!photo) {
    throw photoNotFound();
  }
  return photo;
};

// Run before uploading, so a request that is bound to fail uploads nothing. addPhoto checks again
// with the listing locked.
export const prepareUpload = async (client, farmerId, listingId) => {
  requireOpenListing(await requireOwnListing(client, farmerId, listingId));
  const limits = await findUploadLimits(client);
  const latest = await findLatestRevision(client, farmerId, listingId);
  requireRoom(latest.photos.length, limits.maxCount);
  return limits;
};

export const addPhoto = async (client, farmerId, listingId, photo) => {
  await lockEditableListing(client, farmerId, listingId);
  const revisionId = await openDraftRevision(client, farmerId, listingId);
  const draft = await findLatestRevision(client, farmerId, listingId);
  const { maxCount } = await findUploadLimits(client);
  requireRoom(draft.photos.length, maxCount);

  const photoId = await insertListingPhoto(client, farmerId, listingId, photo);
  await appendRevisionPhoto(client, farmerId, revisionId, photoId);
  return { photoId, url: publicImageUrl(photo.storageKey), cropName: draft.crop_name_en };
};

export const prepareRecheck = async (client, farmerId, listingId, photoId) => {
  requireOpenListing(await requireOwnListing(client, farmerId, listingId));
  const latest = await findLatestRevision(client, farmerId, listingId);
  const photo = requireLatestPhoto(latest, photoId);
  return { photoId: photo.id, url: publicImageUrl(photo.storage_key), cropName: latest.crop_name_en };
};

// FR-11b: the result is stored with the image.
export const saveCheck = async (client, farmerId, photoId, check) => {
  await updatePhotoCheck(client, farmerId, photoId, check);
  await refreshPendingAiSummary(client, farmerId, photoId);
};

export const getPhoto = async (client, farmerId, listingId, photoId) => {
  const photo = await findPhotoById(client, farmerId, listingId, photoId);
  if (!photo) {
    throw photoNotFound();
  }
  return presentPhoto(photo);
};

// FR-11c: a doubtful result can be sent to an administrator.
export const sendPhotoToReview = async (client, farmerId, listingId, photoId) => {
  await lockEditableListing(client, farmerId, listingId);
  const latest = await findLatestRevision(client, farmerId, listingId);
  const photo = requireLatestPhoto(latest, photoId);
  if (photo.ai_result === 'match') {
    throw conflict('PHOTO_NOT_FLAGGED', 'The automated check did not flag this photo');
  }
  await markPhotoSentToReview(client, farmerId, photo.id);
  return getPhoto(client, farmerId, listingId, photo.id);
};

export const reorderPhotos = async (client, farmerId, listingId, photoIds) => {
  await lockEditableListing(client, farmerId, listingId);
  const latest = await findLatestRevision(client, farmerId, listingId);
  if (latest.status !== 'draft') {
    throw conflict('NO_DRAFT_REVISION', 'Only the photos of a draft can be reordered');
  }
  const wanted = photoIds.map((id) => id.toLowerCase());
  const current = new Set(latest.photos.map((photo) => photo.id));
  if (
    wanted.length !== current.size ||
    new Set(wanted).size !== wanted.length ||
    !wanted.every((id) => current.has(id))
  ) {
    throw createHttpError(422, 'Validation failed', {
      code: 'VALIDATION_FAILED',
      errors: [{ field: 'photo_ids', message: 'Send every photo of the draft exactly once' }],
    });
  }
  await replaceRevisionPhotos(client, farmerId, latest.id, wanted);
  return getListingDetail(client, farmerId, listingId);
};

// The photo row and file stay: earlier versions still show them.
export const removePhoto = async (client, farmerId, listingId, photoId) => {
  await lockEditableListing(client, farmerId, listingId);
  const latest = await findLatestRevision(client, farmerId, listingId);
  const photo = requireLatestPhoto(latest, photoId);
  const revisionId = await openDraftRevision(client, farmerId, listingId);
  const remaining = latest.photos.filter((item) => item.id !== photo.id).map((item) => item.id);
  await replaceRevisionPhotos(client, farmerId, revisionId, remaining);
  return getListingDetail(client, farmerId, listingId);
};
