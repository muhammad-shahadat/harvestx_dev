import { matchedData } from 'express-validator';
import { LISTING_PHOTO_FIELDS } from '../config/listings.js';
import { withTx } from '../config/db.js';
import { findUploadLimits } from '../models/businessSettingModel.js';
import { checkImage } from '../services/aiCheckService.js';
import {
  addPhoto,
  getPhoto,
  prepareRecheck,
  prepareUpload,
  removePhoto,
  reorderPhotos,
  saveCheck,
  sendPhotoToReview,
} from '../services/listingPhotoService.js';
import { checkDocuments, withUploadedImages } from '../services/uploadService.js';
import { successResponse } from '../utils/response.js';

export const handleGetUploadRules = async (req, res) => {
  const limits = await withTx(findUploadLimits);
  successResponse(res, {
    payload: {
      max_bytes: limits.maxBytes,
      max_count: limits.maxCount,
      allowed_types: limits.allowedTypes,
    },
  });
};

// The AI call sits between two transactions (FR-11a).
const runCheck = async (farmerId, { photoId, url, cropName }) => {
  const { result, raw } = await checkImage({ url, cropName });
  await withTx((client) => saveCheck(client, farmerId, photoId, { result, raw, cropName }));
};

// Check, upload, write, then ask the AI.
export const handleUploadPhoto = async (req, res) => {
  const { id } = matchedData(req, { locations: ['params'] });
  const input = matchedData(req, { locations: ['body'] });
  const farmerId = req.user.id;

  const limits = await withTx((client) => prepareUpload(client, farmerId, id));
  const files = checkDocuments(req.files, LISTING_PHOTO_FIELDS, limits);
  const added = await withUploadedImages(
    files,
    { folder: 'listings', isPublic: true },
    ([asset]) =>
      withTx((client) =>
        addPhoto(client, farmerId, id, {
          storageKey: asset.storageKey,
          width: asset.width,
          height: asset.height,
          byteSize: asset.storedBytes,
          captureSource: input.capture_source,
          capturedAt: input.captured_at ?? null,
          gpsLat: input.gps_lat ?? null,
          gpsLng: input.gps_lng ?? null,
        }),
      ),
  );

  // The photo is saved by now. An error here would make the client upload it a second time.
  try {
    await runCheck(farmerId, added);
  } catch (error) {
    console.error('Could not save the AI check result:', error);
  }

  const photo = await withTx((client) => getPhoto(client, farmerId, id, added.photoId));
  successResponse(res, { status: 201, message: 'Photo added', payload: photo });
};

export const handleRecheckPhoto = async (req, res) => {
  const { id, photo_id: photoId } = matchedData(req);
  const farmerId = req.user.id;
  const target = await withTx((client) => prepareRecheck(client, farmerId, id, photoId));
  await runCheck(farmerId, target);
  const photo = await withTx((client) => getPhoto(client, farmerId, id, target.photoId));
  successResponse(res, { message: 'Photo checked again', payload: photo });
};

export const handleSendPhotoToReview = async (req, res) => {
  const { id, photo_id: photoId } = matchedData(req);
  const photo = await withTx((client) => sendPhotoToReview(client, req.user.id, id, photoId));
  successResponse(res, { message: 'Photo sent for review', payload: photo });
};

export const handleReorderPhotos = async (req, res) => {
  const { id } = matchedData(req, { locations: ['params'] });
  const { photo_ids: photoIds } = matchedData(req, { locations: ['body'] });
  const listing = await withTx((client) => reorderPhotos(client, req.user.id, id, photoIds));
  successResponse(res, { message: 'Photo order saved', payload: listing });
};

export const handleDeletePhoto = async (req, res) => {
  const { id, photo_id: photoId } = matchedData(req);
  const listing = await withTx((client) => removePhoto(client, req.user.id, id, photoId));
  successResponse(res, { message: 'Photo removed', payload: listing });
};
