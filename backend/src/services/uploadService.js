import createHttpError from 'http-errors';
import { cloudinary } from '../config/cloudinary.js';
import { env } from '../config/env.js';
import { IMAGE_FORMATS } from '../utils/imageType.js';

const UPLOAD_TIMEOUT_MS = 30_000;
// How long a link to a private document works (FR-40d).
export const SIGNED_URL_TTL_SECONDS = 5 * 60;

// Private files use Cloudinary's `authenticated` type: no public address serves them.
const PRIVATE_ASSET = { resource_type: 'image', type: 'authenticated' };

export const cloudinaryStore = {
  upload: (buffer, { folder }) =>
    new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          ...PRIVATE_ASSET,
          folder: `${env.cloudinary.folder}/${folder}`,
          allowed_formats: IMAGE_FORMATS,
          timeout: UPLOAD_TIMEOUT_MS,
        },
        (error, result) => {
          if (error) {
            reject(error);
            return;
          }
          resolve({ storageKey: result.public_id });
        },
      );
      stream.end(buffer);
    }),

  destroy: async (storageKey) => {
    await cloudinary.uploader.destroy(storageKey, {
      ...PRIVATE_ASSET,
      invalidate: true,
      timeout: UPLOAD_TIMEOUT_MS,
    });
  },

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

const destroyAll = async (assets) => {
  const results = await Promise.allSettled(assets.map((asset) => store.destroy(asset.storageKey)));
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      console.error(`Could not delete unused upload ${assets[index].storageKey}:`, result.reason);
    }
  });
};

// Uploads first, then runs `work`, which opens its own transaction: no upload happens inside
// one. If anything fails, every asset that did upload is deleted.
export const withUploadedImages = async (files, { folder }, work) => {
  const results = await Promise.allSettled(
    files.map((file) => store.upload(file.buffer, { folder })),
  );
  const assets = results.flatMap((result, index) => {
    if (result.status !== 'fulfilled') {
      return [];
    }
    const { buffer, ...details } = files[index];
    return [{ ...details, byteSize: buffer.length, storageKey: result.value.storageKey }];
  });

  const failed = results.find((result) => result.status === 'rejected');
  if (failed) {
    await destroyAll(assets);
    console.error('Image upload failed:', failed.reason);
    throw createHttpError(502, 'The upload failed', { code: 'UPLOAD_FAILED' });
  }

  try {
    return await work(assets);
  } catch (error) {
    await destroyAll(assets);
    throw error;
  }
};

export const createSignedImageUrl = (storageKey, format) => {
  const expiresAt = Math.floor(Date.now() / 1000) + SIGNED_URL_TTL_SECONDS;
  return {
    url: store.signedUrl(storageKey, { format, expiresAt }),
    expires_at: new Date(expiresAt * 1000).toISOString(),
  };
};
