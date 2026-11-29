import { api, closePool, createCleanup } from './helpers/index.js';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { auditOf, createRefusedCallers } from './helpers/admin.js';
import { createAdmin, REASON, retireTestAccounts } from './helpers/staff.js';

// business_settings is append-only: every version a test adds stays. Tests change only this
// key, which nothing reads yet, and add a version restoring the old value afterwards.
const KEY = 'savings.default_sample_kg';

const cleanup = createCleanup();
let admin;
let original;

const current = async (key = KEY) =>
  (
    await query(
      `SELECT version, value::text AS json, value #>> '{}' AS text
         FROM current_business_settings
        WHERE key = $1`,
      [key],
    )
  )[0];

const versionCount = async (key) =>
  (await query('SELECT count(*)::int AS total FROM business_settings WHERE key = $1', [key]))[0]
    .total;

const post = (key, body, actor = admin) =>
  as(actor, 'post', `/admin/business-settings/${encodeURIComponent(key)}/versions`).send(body);

before(async () => {
  await retireTestAccounts();
  admin = await createAdmin(['settings']);
  original = await current();
});

after(async () => {
  try {
    // A failed test may have left the test value in force.
    const now = await current();
    if (now.json !== original.json) {
      await query(
        `INSERT INTO business_settings (key, value, version, set_by, reason)
         VALUES ($1, $2::jsonb, $3, $4, $5)`,
        [KEY, original.json, now.version + 1, admin.id, `${REASON} restore`],
      );
    }
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-38a business settings: access', () => {
  it('is for administrators with settings only (FR-2b)', async () => {
    const before = await versionCount(KEY);
    for (const user of await createRefusedCallers(cleanup, 'settings')) {
      for (const res of [
        await as(user, 'get', '/admin/business-settings'),
        await as(user, 'get', `/admin/business-settings/${KEY}/versions`),
        await post(KEY, { value: '150', reason: REASON }, user),
      ]) {
        assert.equal(res.status, 403);
      }
    }
    assert.equal((await api().get('/api/v1/admin/business-settings')).status, 401);
    assert.equal(await versionCount(KEY), before);
  });
});

describe('FR-38a business settings: reading', () => {
  it('lists the current values with numbers as text', async () => {
    const res = await as(admin, 'get', '/admin/business-settings');
    assert.equal(res.status, 200);
    const settings = Object.fromEntries(res.body.payload.items.map((item) => [item.key, item]));

    for (const key of ['commission_rate', 'image_max_bytes', 'payment_period_hours', KEY]) {
      assert.equal(typeof settings[key].value, 'string', key);
    }
    assert.ok(Array.isArray(settings.image_allowed_types.value));
    const charge = settings.platform_charge.value;
    assert.ok(['flat', 'percent'].includes(charge.mode));
    assert.equal(typeof (charge.amount ?? charge.rate), 'string');
    assert.equal(settings[KEY].version, original.version);
  });

  it('answers 404 for an unknown key and 422 for a malformed one', async () => {
    for (const res of [
      await as(admin, 'get', '/admin/business-settings/no_such_key/versions'),
      await post('no_such_key', { value: '1', reason: REASON }),
    ]) {
      assert.equal(res.status, 404);
      assert.equal(res.body.code, 'SETTING_NOT_FOUND');
    }
    assert.equal(
      (await as(admin, 'get', '/admin/business-settings/Bad-Key/versions')).status,
      422,
    );
    assert.equal(
      (await as(admin, 'get', `/admin/business-settings/${KEY}/versions?limit=0`)).status,
      422,
    );
  });
});

describe('FR-38a, FR-38b business settings: new versions', () => {
  it("checks each key's value and inserts nothing on a bad one", async () => {
    const bad = {
      acceptance_period_hours: [24, '0', '721', '1.5', '024', '1e2', ''],
      commission_rate: ['1.5', '0.12345', '-0.1', '1e-2', 0.05],
      quantity_tolerance_pct: ['100.01', '5.555'],
      max_failed_delivery_attempts: ['11'],
      price_freshness_days: ['91'],
      image_max_bytes: ['10485761', '1023'],
      image_max_count: ['0', '11'],
      image_allowed_types: [[], ['image/gif'], ['image/png', 'image/png'], 'image/png'],
      platform_charge: [
        { mode: 'flat' },
        { mode: 'flat', amount: '1', rate: '0.1' },
        { mode: 'percent', rate: '2' },
        { mode: 'flat', amount: 5 },
        { mode: 'free' },
        null,
        '0',
      ],
      [KEY]: ['0', '0.0001', null, '1000001'],
      'savings.min_listings': ['0'],
      'savings.traditional_transport_per_kg': ['100000.01', '1.234'],
      'savings.harvestx_commission_pct': ['101', ''],
    };
    for (const [key, values] of Object.entries(bad)) {
      const versions = await versionCount(key);
      for (const value of values) {
        const res = await post(key, { value, reason: REASON });
        assert.equal(res.status, 422, `${key} ${JSON.stringify(value)}`);
        assert.equal(res.body.errors[0].field, 'value');
      }
      assert.equal(await versionCount(key), versions, key);
    }

    const noReason = await post(KEY, { value: '150' });
    assert.equal(noReason.status, 422);
    assert.equal(noReason.body.errors[0].field, 'reason');
  });

  it('adds a version, keeps the old one and writes an audit entry (FR-36h)', async () => {
    const res = await post(KEY, { value: '150.5', reason: REASON });
    assert.equal(res.status, 201);
    const created = res.body.payload;
    assert.equal(created.version, original.version + 1);
    assert.equal(created.value, '150.5');
    assert.equal(created.set_by, admin.id);
    assert.equal(created.reason, REASON);

    // Stored as a number, like the seeded rows, so SQL readers see one type.
    const [stored] = await query(
      'SELECT jsonb_typeof(value) AS type FROM business_settings WHERE id = $1',
      [created.id],
    );
    assert.equal(stored.type, 'number');

    const versions = await as(admin, 'get', `/admin/business-settings/${KEY}/versions?limit=2`);
    assert.deepEqual(
      versions.body.payload.items.map((item) => [item.version, item.value]),
      [
        [original.version + 1, '150.5'],
        [original.version, original.text],
      ],
    );

    const [entry] = (await auditOf('business_setting', KEY)).slice(-1);
    assert.deepEqual(entry, {
      actor_id: admin.id,
      action: 'business_setting.update',
      reason: REASON,
      old_values: { version: original.version, value: original.text },
      new_values: { version: original.version + 1, value: '150.5' },
    });
  });

  it('gives two changes made at once consecutive versions', async () => {
    const start = (await current()).version;
    const results = await Promise.all([
      post(KEY, { value: '160', reason: REASON }),
      post(KEY, { value: '170', reason: REASON }),
    ]);
    assert.deepEqual(
      results.map((res) => res.status),
      [201, 201],
    );
    assert.deepEqual(
      results.map((res) => res.body.payload.version).sort((a, b) => a - b),
      [start + 1, start + 2],
    );
  });

  it('accepts null where the key allows it, and restores the old value', async () => {
    const nullable = await current('savings.harvestx_commission_pct');
    if (nullable.json === 'null') {
      const res = await post('savings.harvestx_commission_pct', { value: null, reason: REASON });
      assert.equal(res.status, 201);
      assert.equal(res.body.payload.value, null);
    }

    const restored = await post(KEY, { value: original.text, reason: `${REASON} restore` });
    assert.equal(restored.status, 201);
    assert.equal((await current()).json, original.json);
  });
});
