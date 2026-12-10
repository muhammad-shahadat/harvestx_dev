import createHttpError from 'http-errors';
import { cloudinary } from '../config/cloudinary.js';
import { env } from '../config/env.js';
import { detectImageType, IMAGE_FORMATS } from '../utils/imageType.js';

const UPLOAD_TIMEOUT_MS = 30_000;
// How long a link to a private document works (FR-40d).
export const SIGNED_URL_TTL_SECONDS = 5 * 60;

// Private files use Cloudinary's `authenticated` type: no public address serves them.
const PRIVATE_ASSET = { resource_type: 'image', type: 'authenticated' };
// Listing photos are the public ones.
const PUBLIC_ASSET = { resource_type: 'image', type: 'upload' };
// Applied on the way in, so the stored file is already smaller (FR-10b) and carries no EXIF,
// which could give away where the farmer was. GPS and time are kept in the database instead.
const PUBLIC_TRANSFORMATION = [
  { width: 1600, height: 1600, crop: 'limit', quality: 'auto', flags: 'force_strip' },
];

const assetType = (isPublic) => (isPublic ? PUBLIC_ASSET : PRIVATE_ASSET);

export const cloudinaryStore = {
  upload: (buffer, { folder, isPublic = false }) =>
    new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          ...assetType(isPublic),
          ...(isPublic && { transformation: PUBLIC_TRANSFORMATION }),
          folder: `${env.cloudinary.folder}/${folder}`,
          allowed_formats: IMAGE_FORMATS,
          timeout: UPLOAD_TIMEOUT_MS,
        },
        (error, result) => {
          if (error) {
            reject(error);
            return;
          }
          resolve({
            storageKey: result.public_id,
            width: result.width,
            height: result.height,
            bytes: result.bytes,
          });
        },
      );
      stream.end(buffer);
    }),

  destroy: async (storageKey, { isPublic = false } = {}) => {
    await cloudinary.uploader.destroy(storageKey, {
      ...assetType(isPublic),
      invalidate: true,
      timeout: UPLOAD_TIMEOUT_MS,
    });
  },

  publicUrl: (storageKey) =>
    cloudinary.url(storageKey, { ...PUBLIC_ASSET, secure: true, analytics: false }),

  // Built locally from the API secret; no request is made.
  signedUrl: (storageKey, { format, expiresAt }) =>
    cloudinary.utils.private_download_url(storageKey, format, {
      ...PRIVATE_ASSET,
      expires_at: expiresAt,
    }),
};

let store = cloudinaryStore;

// Tests replace the store with a stub, so they never call Cloudinary.
export const setImageStore = (replacement) => {
  store = replacement;
};

// `files` is multer's { field: [file] }; `documents` lists the fields the route accepts.
export const checkDocuments = (files, documents, { maxBytes, allowedTypes }) => {
  const errors = [];
  const checked = [];

  for (const { name, required } of documents) {
    const sent = files?.[name] ?? [];
    if (required && sent.length === 0) {
      errors.push({ field: name, message: 'This file is required' });
    }
    for (const { buffer } of sent) {
      const type = detectImageType(buffer);
      if (!type || !allowedTypes.includes(type.mimeType)) {
        errors.push({ field: name, message: 'The file must be a JPEG, PNG or WebP image' });
      } else if (buffer.length > maxBytes) {
        errors.push({ field: name, message: `The file must be at most ${maxBytes} bytes` });
      } else {
        checked.push({ docType: name, mimeType: type.mimeType, buffer });
      }
    }
  }

  if (errors.length > 0) {
    throw createHttpError(422, 'Validation failed', { code: 'VALIDATION_FAILED', errors });
  }
  return checked;
};

const destroyAll = async (assets, isPublic) => {
  const results = await Promise.allSettled(
    assets.map((asset) => store.destroy(asset.storageKey, { isPublic })),
  );
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      console.error(`Could not delete unused upload ${assets[index].storageKey}:`, result.reason);
    }
  });
};

// Uploads first, then runs `work`, which opens its own transaction: no upload happens inside
// one. If anything fails, every asset that did upload is deleted.
export const withUploadedImages = async (files, { folder, isPublic = false }, work) => {
  const results = await Promise.allSettled(
    files.map((file) => store.upload(file.buffer, { folder, isPublic })),
  );
  const assets = results.flatMap((result, index) => {
    if (result.status !== 'fulfilled') {
      return [];
    }
    const { buffer, ...details } = files[index];
    const { storageKey, width = null, height = null, bytes } = result.value;
    return [
      {
        ...details,
        byteSize: buffer.length,
        storedBytes: bytes ?? buffer.length,
        width,
        height,
        storageKey,
      },
    ];
  });

  const failed = results.find((result) => result.status === 'rejected');
  if (failed) {
    await destroyAll(assets, isPublic);
    console.error('Image upload failed:', failed.reason);
    throw createHttpError(502, 'The upload failed', { code: 'UPLOAD_FAILED' });
  }

  try {
    return await work(assets);
  } catch (error) {
    await destroyAll(assets, isPublic);
    throw error;
  }
};

export const publicImageUrl = (storageKey) => store.publicUrl(storageKey);

export const createSignedImageUrl = (storageKey, format) => {
  const expiresAt = Math.floor(Date.now() / 1000) + SIGNED_URL_TTL_SECONDS;
  return {
    url: store.signedUrl(storageKey, { format, expiresAt }),
    expires_at: new Date(expiresAt * 1000).toISOString(),
  };
};
