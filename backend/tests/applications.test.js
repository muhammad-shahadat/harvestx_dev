import { api, closePool, createCleanup } from './helpers/index.js';
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { query } from './helpers/auth.js';
import { as, createUpazila, GAZIPUR } from './helpers/data.js';
import {
  applicationRows,
  attachmentRows,
  buyerFields,
  CARD_NUMBER,
  createApplicant,
  farmerFields,
  submit,
  submitFarmer,
} from './helpers/applications.js';
import { createAdmin, retireTestAccounts } from './helpers/staff.js';
import { imageStore, jpeg, png, webp } from './helpers/uploads.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { decryptField } from '../src/utils/fieldCrypto.js';

const cleanup = createCleanup();
let upazila;
let otherDistrict;

before(async () => {
  await retireTestAccounts();
  upazila = await createUpazila(cleanup);
  otherDistrict = await createUpazila(cleanup, GAZIPUR);
});

beforeEach(async () => {
  imageStore.reset();
  await resetRateLimits();
});

after(async () => {
  try {
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

const fieldsIn = (res) => res.body.errors.map((error) => error.field).sort();

const nothingStored = async (userId) => {
  assert.equal((await applicationRows(userId)).length, 0);
  assert.equal((await attachmentRows(userId)).length, 0);
  assert.deepEqual(imageStore.kept(), []);
};

describe('FR-2c applications: who may apply', () => {
  it('refuses other roles, suspended accounts and anonymous callers', async () => {
    for (const role of ['farmer', 'buyer', 'admin', 'logistics_operator']) {
      const user = await createApplicant(cleanup, { role });
      const res = await submitFarmer(user, upazila);
      assert.equal(res.status, 403, role);
      assert.equal(res.body.code, 'FORBIDDEN');
    }
    const suspended = await createApplicant(cleanup, { status: 'suspended' });
    const res = await submitFarmer(suspended, upazila);
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'ACCOUNT_SUSPENDED');

    assert.equal((await api().post('/api/v1/applications/farmer')).status, 401);
    assert.equal((await api().get('/api/v1/applications/me')).status, 401);
    assert.equal(imageStore.uploads.length, 0);
  });

  it('FR-40c limits how often one address may submit', async () => {
    const user = await createApplicant(cleanup);
    const statuses = [];
    for (let attempt = 0; attempt < 11; attempt += 1) {
      statuses.push((await as(user, 'post', '/applications/buyer').send({})).status);
    }
    assert.deepEqual(statuses, [...Array(10).fill(422), 429]);
  });
});

describe('FR-3a, FR-4a applications: validation', () => {
  it('checks every field', async () => {
    const user = await createApplicant(cleanup);

    const farmer = await as(user, 'post', '/applications/farmer').send({});
    assert.equal(farmer.status, 422);
    assert.deepEqual(fieldsIn(farmer), [
      'district_id',
      'farm_address',
      'farmer_card_number',
      'full_name',
      'upazila_id',
    ]);

    const buyer = await submit(user, 'buyer', {
      ...buyerFields(upazila),
      business_type: 'factory',
      mobile: '123',
    });
    assert.equal(buyer.status, 422);
    assert.deepEqual(fieldsIn(buyer), ['business_type', 'mobile']);

    for (const farmer_card_number of ['12345', '1'.repeat(21), '12345abc']) {
      const res = await submit(user, 'farmer', farmerFields(upazila, { farmer_card_number }), {
        farmer_card_front: png(),
      });
      assert.deepEqual(fieldsIn(res), ['farmer_card_number'], farmer_card_number);
    }
    await nothingStored(user.id);
  });

  it('refuses an upazila outside the district before uploading', async () => {
    const user = await createApplicant(cleanup);
    const res = await submit(
      user,
      'farmer',
      farmerFields(upazila, { upazila_id: otherDistrict.id }),
      { farmer_card_front: png() },
    );
    assert.equal(res.status, 422);
    assert.deepEqual(fieldsIn(res), ['upazila_id']);
    assert.equal(imageStore.uploads.length, 0);
  });

  it('FR-40d checks the file signature, the size and which files are sent', async () => {
    const user = await createApplicant(cleanup);
    const cases = [
      [{}, 422, 'VALIDATION_FAILED'],
      // Named .png, but not an image.
      [{ farmer_card_front: Buffer.from('<svg onload="x()"></svg>') }, 422, 'VALIDATION_FAILED'],
      [
        { farmer_card_front: png(), farmer_card_back: Buffer.from('%PDF-1.7') },
        422,
        'VALIDATION_FAILED',
      ],
      // Over the image_max_bytes setting (5 MiB), then over the hard cap.
      [{ farmer_card_front: png(5 * 1024 * 1024 + 1) }, 422, 'VALIDATION_FAILED'],
      [{ farmer_card_front: png(10 * 1024 * 1024 + 1) }, 413, 'UPLOAD_REJECTED'],
      [{ farmer_card_front: [png(), png()] }, 400, 'UPLOAD_REJECTED'],
      [{ trade_license: png() }, 400, 'UPLOAD_REJECTED'],
    ];
    for (const [files, status, code] of cases) {
      const res = await submit(user, 'farmer', farmerFields(upazila), files);
      assert.equal(res.status, status, `${Object.keys(files)} ${res.body.code}`);
      assert.equal(res.body.code, code);
    }

    const broken = await as(user, 'post', '/applications/farmer')
      .set('Content-Type', 'multipart/form-data; boundary=x')
      .send('--x\r\nContent-Disposition: form-data; name="full_name"\r\n\r\nunfinished');
    assert.equal(broken.status, 400);

    assert.equal(imageStore.uploads.length, 0);
    await nothingStored(user.id);
  });
});

describe('FR-3 applications: farmer submission', () => {
  it('stores private documents and an encrypted card number (FR-3e, FR-40a)', async () => {
    const user = await createApplicant(cleanup);
    const res = await submit(
      user,
      'farmer',
      // Bengali digits and separators are stored as plain digits.
      farmerFields(upazila, { farmer_card_number: '১২৩৪-৫৬৭৮ ৯০' }),
      { farmer_card_front: jpeg(), farmer_card_back: webp() },
    );

    assert.equal(res.status, 201);
    assert.equal(res.headers['cache-control'], 'no-store');
    const { payload } = res.body;
    assert.equal(payload.status, 'pending');
    assert.equal(payload.kind, 'farmer');
    assert.equal(payload.supersedes_id, null);
    assert.equal(payload.details.farmer_card_last4, '7890');
    // The applicant gets nothing that leads back to a document, and no full number.
    assert.doesNotMatch(res.text, /storage_key|attachment|documents|signed|1234567890|_enc/);

    const [row] = await query(
      `SELECT farmer_card_number_enc AS enc, farmer_card_last4 AS last4
         FROM farmer_application_details
        WHERE application_id = $1`,
      [payload.id],
    );
    assert.equal(row.last4, '7890');
    assert.ok(!row.enc.includes(CARD_NUMBER));
    assert.equal(decryptField(row.enc), CARD_NUMBER);

    const attachments = await attachmentRows(user.id);
    assert.deepEqual(attachments.map((a) => [a.bucket, a.mime_type]).sort(), [
      ['private', 'image/jpeg'],
      ['private', 'image/webp'],
    ]);
    assert.deepEqual(
      attachments.map((a) => a.storage_key).sort(),
      imageStore.kept().sort(),
    );
    assert.ok(imageStore.uploads.every((upload) => upload.folder === 'applications'));

    const links = await query(
      'SELECT doc_type FROM application_documents WHERE application_id = $1 ORDER BY doc_type',
      [payload.id],
    );
    assert.deepEqual(
      links.map((link) => link.doc_type),
      ['farmer_card_back', 'farmer_card_front'],
    );
  });

  it('allows one pending application, of either kind', async () => {
    const user = await createApplicant(cleanup);
    assert.equal((await submitFarmer(user, upazila)).status, 201);
    imageStore.reset();

    for (const res of [
      await submitFarmer(user, upazila),
      await submit(user, 'buyer', buyerFields(upazila)),
    ]) {
      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'APPLICATION_PENDING');
    }
    assert.equal(imageStore.uploads.length, 0);
    assert.equal((await applicationRows(user.id)).length, 1);
  });

  it('keeps one of two submissions made at once and deletes the other uploads', async () => {
    const user = await createApplicant(cleanup);
    // Both requests are held until both have passed the check made before uploading.
    let release;
    const bothUploading = new Promise((resolve) => {
      release = resolve;
    });
    let started = 0;
    imageStore.onUpload = () => {
      started += 1;
      if (started === 2) {
        release();
      }
      return bothUploading;
    };

    const results = await Promise.all([
      submitFarmer(user, upazila),
      submitFarmer(user, upazila),
    ]);

    assert.deepEqual(results.map((res) => res.status).sort(), [201, 409]);
    assert.equal((await applicationRows(user.id)).length, 1);
    assert.equal(imageStore.uploads.length, 2);
    assert.equal(imageStore.destroyed.length, 1);
    assert.deepEqual(
      (await attachmentRows(user.id)).map((a) => a.storage_key),
      imageStore.kept(),
    );
  });

  it('deletes what did upload when another upload fails', async (t) => {
    t.mock.method(console, 'error', () => {});
    const user = await createApplicant(cleanup);
    imageStore.onUpload = (buffer) => {
      if (buffer.length === 99) {
        throw new Error('provider down');
      }
    };

    const res = await submitFarmer(user, upazila, {
      farmer_card_front: png(),
      farmer_card_back: png(99),
    });

    assert.equal(res.status, 502);
    assert.equal(res.body.code, 'UPLOAD_FAILED');
    assert.doesNotMatch(res.text, /provider down/);
    assert.equal(imageStore.destroyed.length, 1);
    await nothingStored(user.id);
  });

  it('checks the account again after uploading and deletes the uploads (FR-2e)', async () => {
    const user = await createApplicant(cleanup);
    imageStore.onUpload = () =>
      query("UPDATE users SET account_status = 'suspended' WHERE id = $1", [user.id]);

    const res = await submitFarmer(user, upazila);

    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'ACCOUNT_SUSPENDED');
    assert.equal(imageStore.destroyed.length, 1);
    await nothingStored(user.id);
  });
});

describe('FR-4 applications: buyer submission', () => {
  it('does not require documents (FR-4a)', async () => {
    const user = await createApplicant(cleanup);
    const res = await submit(user, 'buyer', buyerFields(upazila));

    assert.equal(res.status, 201);
    assert.equal(res.body.payload.kind, 'buyer');
    assert.equal(res.body.payload.details.business_name, 'test_business');
    assert.equal(imageStore.uploads.length, 0);
  });

  it('accepts a trade licence and other documents', async () => {
    const user = await createApplicant(cleanup);
    const res = await submit(user, 'buyer', buyerFields(upazila), {
      trade_license: png(),
      other: [jpeg(), jpeg()],
    });

    assert.equal(res.status, 201);
    assert.equal((await attachmentRows(user.id)).length, 3);
  });
});

describe('FR-3c, FR-4c applications: own history', () => {
  it('shows only the caller their applications, without documents', async () => {
    const owner = await createApplicant(cleanup);
    const stranger = await createApplicant(cleanup);
    const created = (await submitFarmer(owner, upazila)).body.payload;

    const mine = await as(owner, 'get', '/applications/me');
    assert.equal(mine.status, 200);
    assert.equal(mine.headers['cache-control'], 'no-store');
    assert.deepEqual(mine.body.payload.items, [created]);
    assert.equal(mine.body.payload.pagination.total, 1);
    assert.doesNotMatch(mine.text, /storage_key|attachment|documents|decided_by|1234567890/);

    // Neither parameters nor the body can name another user.
    const other = await as(stranger, 'get', `/applications/me?user_id=${owner.id}`);
    assert.deepEqual(other.body.payload.items, []);
    assert.equal(other.body.payload.pagination.total, 0);

    assert.equal((await as(owner, 'get', '/applications/me?limit=101')).status, 422);
  });

  it('FR-3e gives the applicant no way to a document', async () => {
    const owner = await createApplicant(cleanup);
    const created = (await submitFarmer(owner, upazila)).body.payload;
    const [attachment] = await attachmentRows(owner.id);
    // Even an administrator needs the approvals permission.
    const admin = await createAdmin(['user_management'], { cleanup });

    for (const user of [owner, admin]) {
      for (const path of [
        '/admin/applications',
        `/admin/applications/${created.id}`,
        `/admin/applications/${created.id}/documents/${attachment.id}`,
      ]) {
        assert.equal((await as(user, 'get', path)).status, 403, path);
      }
    }
    assert.equal(imageStore.signed.length, 0);
  });
});
