// The stub that stands in for Cloudinary. Import it in any test that can reach an upload.
import { randomUUID } from 'node:crypto';
import { setImageStore } from '../../src/services/uploadService.js';

export const imageStore = {
  uploads: [],
  destroyed: [],
  signed: [],
  // Set to make an upload wait or fail; it is awaited before the upload "succeeds".
  onUpload: null,
  reset() {
    this.uploads = [];
    this.destroyed = [];
    this.signed = [];
    this.onUpload = null;
  },
  // Uploads that were neither deleted: these are the assets that still exist.
  kept() {
    return this.uploads
      .map((upload) => upload.storageKey)
      .filter((key) => !this.destroyed.includes(key));
  },
};

setImageStore({
  upload: async (buffer, { folder, isPublic }) => {
    await imageStore.onUpload?.(buffer);
    const storageKey = `test_harvestx/${folder}/${randomUUID()}`;
    imageStore.uploads.push({ storageKey, folder, isPublic, byteSize: buffer.length });
    return { storageKey, width: 800, height: 600, bytes: buffer.length };
  },
  destroy: async (storageKey) => {
    imageStore.destroyed.push(storageKey);
  },
  publicUrl: (storageKey) => `https://images.test/${storageKey}`,
  signedUrl: (storageKey, options) => {
    imageStore.signed.push({ storageKey, ...options });
    return `https://signed.test/${storageKey}?expires_at=${options.expiresAt}`;
  },
});

const image = (header, size = 64) => {
  const buffer = Buffer.alloc(size);
  Buffer.from(header).copy(buffer);
  return buffer;
};

export const PNG_HEADER = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
export const png = (size) => image(PNG_HEADER, size);
export const jpeg = (size) => image([0xff, 0xd8, 0xff, 0xe0], size);
export const webp = (size) => image([...Buffer.from('RIFF\0\0\0\0WEBP')], size);
