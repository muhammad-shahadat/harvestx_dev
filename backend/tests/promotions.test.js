import { api, closePool, createCleanup, testName } from './helpers/index.js';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { query } from './helpers/auth.js';
import { as, DHAKA } from './helpers/data.js';
import { auditOf, createRefusedCallers, fieldsIn } from './helpers/admin.js';
import { createAdmin, retireTestAccounts } from './helpers/staff.js';

const cleanup = createCleanup();
const DAY = 24 * 60 * 60 * 1000;
let admin;
let cropId;

const inDays = (days) => new Date(Date.now() + days * DAY).toISOString();

const valid = (overrides = {}) => ({
  name: testName('promotion'),
  kind: 'percent',
  value: '10',
  starts_at: inDays(-1),
  ends_at: inDays(30),
  ...overrides,
});

const create = async (body = valid(), actor = admin) => {
  const res = await as(actor, 'post', '/admin/promotions').send(body);
  if (res.status === 201) {
    cleanup.track('promotions', 'id', res.body.payload.id);
  }
  return res;
};

const patch = (id, body, actor = admin) =>
  as(actor, 'patch', `/admin/promotions/${id}`).send(body);

// The table is shared, so other rows may come first.
const findListed = async (filter, id) => {
  for (let page = 1; ; page += 1) {
    const res = await as(admin, 'get', `/admin/promotions?${filter}&limit=100&page=${page}`);
    assert.equal(res.status, 200);
    const found = res.body.payload.items.find((item) => item.id === id);
    if (found || page >= res.body.payload.pagination.total_pages) {
      return found;
    }
  }
};

before(async () => {
  await retireTestAccounts();
  admin = await createAdmin(['settings']);
  const [crop] = await query(
    "INSERT INTO crops (name_bn, name_en) VALUES ('test_ফসল', $1) RETURNING id",
    [testName('crop')],
  );
  cropId = crop.id;
  cleanup.track('crops', 'id', cropId);
});

after(async () => {
  try {
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-23c promotions: access', () => {
  it('is for administrators with settings only (FR-2b)', async () => {
    const promotion = (await create()).body.payload;
    for (const user of await createRefusedCallers(cleanup, 'settings')) {
      for (const res of [
        await as(user, 'get', '/admin/promotions'),
        await create(valid(), user),
        await patch(promotion.id, { is_active: false }, user),
      ]) {
        assert.equal(res.status, 403);
      }
    }
    assert.equal((await api().get('/api/v1/admin/promotions')).status, 401);
    assert.equal((await auditOf('promotion', promotion.id)).length, 1);
  });
});

describe('FR-23c promotions: validation', () => {
  it('refuses bad fields', async () => {
    const res = await create({
      name: '',
      kind: 'bogus',
      value: '1e3',
      starts_at: '2030-01-01T00:00:00',
      ends_at: '2030-02-30T00:00:00Z',
      district_id: 0,
      crop_id: 'abc',
      min_subtotal: '-1',
      is_active: 'yes',
    });
    assert.equal(res.status, 422);
    assert.deepEqual(fieldsIn(res), [
      'crop_id',
      'district_id',
      'ends_at',
      'is_active',
      'kind',
      'min_subtotal',
      'name',
      'starts_at',
      'value',
    ]);

    for (const value of ['0', '-1', '10.123', 10, '1000000000000']) {
      assert.deepEqual(fieldsIn(await create(valid({ value }))), ['value'], String(value));
    }
  });

  it('checks the rules across fields', async () => {
    const cases = [
      [valid({ ends_at: inDays(-2) }), ['ends_at']],
      [valid({ starts_at: inDays(-10), ends_at: inDays(-5) }), ['ends_at']],
      [valid({ value: '100.01' }), ['value']],
      [valid({ district_id: 999, crop_id: 2_147_483_647 }), ['crop_id', 'district_id']],
    ];
    for (const [body, fields] of cases) {
      const res = await create(body);
      assert.equal(res.status, 422);
      assert.deepEqual(fieldsIn(res), fields);
    }
    // A fixed amount may be above 100.
    assert.equal((await create(valid({ kind: 'fixed', value: '150' }))).status, 201);
  });
});

describe('FR-23c, FR-38b promotions: create, list and change', () => {
  it('creates a scoped promotion with an audit entry (FR-36h)', async () => {
    const res = await create(
      valid({ district_id: DHAKA, crop_id: cropId, min_subtotal: '500', value: '12.5' }),
    );
    assert.equal(res.status, 201);
    const promotion = res.body.payload;
    assert.equal(promotion.value, '12.50');
    assert.equal(promotion.min_subtotal, '500.00');
    assert.equal(promotion.created_by, admin.id);
    assert.equal(promotion.is_active, true);
    assert.match(promotion.starts_at, /Z$/);

    const [entry] = await auditOf('promotion', promotion.id);
    assert.equal(entry.action, 'promotion.create');
    assert.equal(entry.new_values.value, '12.50');

    assert.deepEqual(await findListed('is_active=true', promotion.id), promotion);
    assert.equal(await findListed('is_active=false', promotion.id), undefined);
    assert.equal((await as(admin, 'get', '/admin/promotions?is_active=maybe')).status, 422);
  });

  it('changes a promotion, checking the merged result', async () => {
    const promotion = (await create(valid({ district_id: DHAKA }))).body.payload;

    // The stored kind is percent, so 150 is refused.
    assert.deepEqual(fieldsIn(await patch(promotion.id, { value: '150' })), ['value']);
    assert.deepEqual(
      fieldsIn(await patch(promotion.id, { ends_at: promotion.starts_at })),
      ['ends_at'],
    );

    const res = await patch(promotion.id, {
      kind: 'fixed',
      value: '150',
      district_id: null,
      is_active: false,
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.district_id, null);
    assert.equal(res.body.payload.created_by, admin.id);

    const entries = await auditOf('promotion', promotion.id);
    assert.deepEqual(entries.at(-1), {
      actor_id: admin.id,
      action: 'promotion.update',
      reason: null,
      old_values: { kind: 'percent', value: '10.00', district_id: DHAKA, is_active: true },
      new_values: { kind: 'fixed', value: '150.00', district_id: null, is_active: false },
    });

    // An ended promotion can still be edited, for example to switch it off.
    await query("UPDATE promotions SET starts_at = now() - interval '3 days', ends_at = now() - interval '1 day' WHERE id = $1", [
      promotion.id,
    ]);
    assert.equal((await patch(promotion.id, { name: testName('ended') })).status, 200);
  });

  it('answers 404 for an unknown promotion and 422 for a bad id or empty change', async () => {
    const missing = await patch(randomUUID(), { is_active: false });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.code, 'PROMOTION_NOT_FOUND');
    assert.equal((await patch('not-a-uuid', { is_active: false })).status, 422);
    assert.equal((await patch(randomUUID(), {})).status, 422);
  });
});
