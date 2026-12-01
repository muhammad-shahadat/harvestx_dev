// No database and no network: the SDK calls that would leave the machine are mocked.
import './helpers/setupEnv.js';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cloudinary } from '../src/config/cloudinary.js';
import { cloudinaryStore } from '../src/services/uploadService.js';
import { decryptField, encryptField } from '../src/utils/fieldCrypto.js';
import { detectImageType } from '../src/utils/imageType.js';
import { jpeg, png, webp } from './helpers/uploads.js';

describe('FR-40d image signatures', () => {
  it('recognises JPEG, PNG and WebP by their first bytes only', () => {
    assert.equal(detectImageType(jpeg()).mimeType, 'image/jpeg');
    assert.equal(detectImageType(png()).mimeType, 'image/png');
    assert.equal(detectImageType(webp()).mimeType, 'image/webp');

    for (const bytes of ['', 'GIF89a', '<svg/>', '%PDF-1.7', 'RIFF0000WAVE']) {
      assert.equal(detectImageType(Buffer.from(bytes)), null, bytes);
    }
  });
});

describe('FR-40a field encryption', () => {
  it('uses a new IV each time and refuses altered data', () => {
    const first = encryptField('1234567890');
    const second = encryptField('1234567890');

    assert.notDeepEqual(first, second);
    assert.equal(decryptField(first), '1234567890');
    assert.equal(decryptField(second), '1234567890');
    assert.ok(!first.includes('1234567890'));

    const altered = Buffer.from(first);
    altered[altered.length - 1] ^= 1;
    assert.throws(() => decryptField(altered));
  });
});

describe('FR-40d Cloudinary settings', () => {
  it('configures the SDK from env.js, which removes the variable it would read', () => {
    assert.equal(process.env.CLOUDINARY_URL, undefined);
    assert.equal(cloudinary.config().cloud_name, 'test-cloud');
    assert.equal(cloudinary.config().api_key, '000000000000000');
  });

  it('uploads and deletes private assets as authenticated images', async (t) => {
    let uploadOptions;
    t.mock.method(cloudinary.uploader, 'upload_stream', (options, done) => {
      uploadOptions = options;
      return { end: () => done(undefined, { public_id: 'test_harvestx/applications/abc' }) };
    });
    const destroy = t.mock.method(cloudinary.uploader, 'destroy', async () => ({}));

    const result = await cloudinaryStore.upload(png(), { folder: 'applications' });
    await cloudinaryStore.destroy(result.storageKey);

    assert.equal(result.storageKey, 'test_harvestx/applications/abc');
    assert.equal(uploadOptions.type, 'authenticated');
    assert.equal(uploadOptions.resource_type, 'image');
    assert.equal(uploadOptions.folder, 'test_harvestx/applications');
    assert.deepEqual(uploadOptions.allowed_formats, ['jpg', 'png', 'webp']);
    assert.equal(destroy.mock.calls[0].arguments[1].type, 'authenticated');
  });

  it('uploads listing photos as public images, resized and without metadata', async (t) => {
    let uploadOptions;
    t.mock.method(cloudinary.uploader, 'upload_stream', (options, done) => {
      uploadOptions = options;
      const result = { public_id: 'test_harvestx/listings/abc', width: 10, height: 20, bytes: 30 };
      return { end: () => done(undefined, result) };
    });
    const destroy = t.mock.method(cloudinary.uploader, 'destroy', async () => ({}));

    const result = await cloudinaryStore.upload(png(), { folder: 'listings', isPublic: true });
    await cloudinaryStore.destroy(result.storageKey, { isPublic: true });
    const url = new URL(cloudinaryStore.publicUrl(result.storageKey));

    assert.deepEqual(result, {
      storageKey: 'test_harvestx/listings/abc',
      width: 10,
      height: 20,
      bytes: 30,
    });
    assert.equal(uploadOptions.type, 'upload');
    assert.equal(uploadOptions.resource_type, 'image');
    assert.deepEqual(uploadOptions.allowed_formats, ['jpg', 'png', 'webp']);
    assert.equal(uploadOptions.transformation[0].crop, 'limit');
    assert.equal(uploadOptions.transformation[0].flags, 'force_strip');
    assert.equal(destroy.mock.calls[0].arguments[1].type, 'upload');
    assert.equal(url.protocol, 'https:');
    assert.match(url.pathname, /\/image\/upload\/.*test_harvestx\/listings\/abc$/);
    assert.doesNotMatch(url.href, /test-secret/);
  });

  it('signs a download URL that expires', () => {
    const url = new URL(
      cloudinaryStore.signedUrl('test_harvestx/applications/abc', {
        format: 'png',
        expiresAt: 2_000_000_000,
      }),
    );

    assert.equal(url.protocol, 'https:');
    assert.equal(url.searchParams.get('type'), 'authenticated');
    assert.equal(url.searchParams.get('expires_at'), '2000000000');
    assert.ok(url.searchParams.get('signature'));
    assert.doesNotMatch(url.href, /test-secret/);
  });
});
