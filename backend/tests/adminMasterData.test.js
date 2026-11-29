import { api, closePool, createCleanup, testName } from './helpers/index.js';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { query } from './helpers/auth.js';
import { as, createUpazila, DHAKA, GAZIPUR } from './helpers/data.js';
import { auditOf, createRefusedCallers, fieldsIn } from './helpers/admin.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';

const cleanup = createCleanup();
let admin;
let dhakaUpazila;
let gazipurUpazila;
let gazipurNames;

const send = (method, path, body = {}, actor = admin) =>
  as(actor, method, `/admin${path}`).send(body);

const restoreGazipur = () =>
  query('UPDATE districts SET name_bn = $2, name_en = $3 WHERE id = $1', [
    GAZIPUR,
    gazipurNames.name_bn,
    gazipurNames.name_en,
  ]);

// Created through the API, then deleted after the tests (newest first).
const createCrop = async (overrides = {}) => {
  const res = await send('post', '/crops', {
    name_bn: 'test_ফসল',
    name_en: testName('crop'),
    ...overrides,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  cleanup.track('crops', 'id', res.body.payload.id);
  return res.body.payload;
};

const createMarket = async (overrides = {}) => {
  const res = await send('post', '/markets', {
    name_bn: 'test_বাজার',
    name_en: testName('market'),
    district_id: DHAKA,
    ...overrides,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  cleanup.track('markets', 'id', res.body.payload.id);
  return res.body.payload;
};

before(async () => {
  await retireTestAccounts();
  admin = await createAdmin(['master_data']);
  dhakaUpazila = await createUpazila(cleanup, DHAKA);
  gazipurUpazila = await createUpazila(cleanup, GAZIPUR);
  [gazipurNames] = await query('SELECT name_bn, name_en FROM districts WHERE id = $1', [GAZIPUR]);
});

after(async () => {
  try {
    await restoreGazipur();
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-36g master data admin: access', () => {
  it('is for administrators with master_data only (FR-2b)', async () => {
    const requests = [
      ['post', '/crops'],
      ['patch', '/crops/1'],
      ['post', '/crops/1/aliases'],
      ['delete', '/crops/1/aliases/1'],
      ['post', '/units'],
      ['patch', '/units/1'],
      ['patch', `/districts/${GAZIPUR}`],
      ['post', '/upazilas'],
      ['patch', `/upazilas/${dhakaUpazila.id}`],
      ['post', '/markets'],
      ['patch', '/markets/1'],
    ];
    // Earlier runs leave audit entries on the seeded district, so count rather than expect none.
    const auditsBefore = (await auditOf('district', GAZIPUR)).length;
    for (const user of await createRefusedCallers(cleanup, 'master_data')) {
      for (const [method, path] of requests) {
        const res = await send(method, path, { name_bn: 'x', name_en: 'x' }, user);
        assert.equal(res.status, 403, `${method} ${path}`);
      }
    }
    assert.equal((await api().post('/api/v1/admin/crops').send({})).status, 401);
    assert.equal((await auditOf('district', GAZIPUR)).length, auditsBefore);
  });
});

describe('FR-36g, FR-36h crops and aliases', () => {
  it('validates names and refuses a duplicate English name', async () => {
    const empty = await send('post', '/crops', { name_bn: '  ', name_en: 'bad\u0007name' });
    assert.equal(empty.status, 422);
    assert.deepEqual(fieldsIn(empty), ['name_bn', 'name_en']);

    const crop = await createCrop();
    const duplicate = await send('post', '/crops', { name_bn: 'x', name_en: crop.name_en });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.code, 'DUPLICATE_RECORD');

    assert.equal((await send('patch', `/crops/${crop.id}`, {})).status, 422);
    assert.equal((await send('patch', '/crops/abc', { name_bn: 'x' })).status, 422);
    const missing = await send('patch', '/crops/2147483647', { name_bn: 'x' });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.code, 'CROP_NOT_FOUND');
  });

  it('creates and changes a crop with audit entries; inactive crops leave /crops', async () => {
    const crop = await createCrop();
    assert.equal(crop.is_active, true);
    assert.deepEqual(crop.aliases, []);

    const res = await send('patch', `/crops/${crop.id}`, { is_active: false, name_bn: 'test_নতুন' });
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.is_active, false);

    assert.deepEqual(await auditOf('crop', crop.id), [
      {
        actor_id: admin.id,
        action: 'crop.create',
        reason: null,
        old_values: null,
        new_values: { name_bn: 'test_ফসল', name_en: crop.name_en, is_active: true },
      },
      {
        actor_id: admin.id,
        action: 'crop.update',
        reason: null,
        old_values: { name_bn: 'test_ফসল', is_active: true },
        new_values: { name_bn: 'test_নতুন', is_active: false },
      },
    ]);

    // Sending the same values again changes nothing and is not audited.
    await send('patch', `/crops/${crop.id}`, { is_active: false });
    assert.equal((await auditOf('crop', crop.id)).length, 2);

    const general = await createAccount({ cleanup });
    const list = await as(general, 'get', '/crops?limit=100');
    const ids = list.body.payload.items.map((item) => item.id);
    assert.ok(!ids.includes(crop.id));
  });

  it('adds and removes aliases; an alias is reached only through its crop (FR-6a)', async () => {
    const crop = await createCrop();
    const other = await createCrop();

    assert.deepEqual(
      fieldsIn(await send('post', `/crops/${crop.id}/aliases`, { alias: '', lang: 'fr' })),
      ['alias', 'lang'],
    );
    const added = await send('post', `/crops/${crop.id}/aliases`, { alias: 'test_alu', lang: 'en' });
    assert.equal(added.status, 201);
    const alias = added.body.payload;
    assert.equal(alias.crop_id, crop.id);

    const duplicate = await send('post', `/crops/${crop.id}/aliases`, {
      alias: 'test_alu',
      lang: 'bn',
    });
    assert.equal(duplicate.status, 409);
    const unknownCrop = await send('post', '/crops/2147483647/aliases', {
      alias: 'test_x',
      lang: 'en',
    });
    assert.equal(unknownCrop.status, 404);

    const crossed = await send('delete', `/crops/${other.id}/aliases/${alias.id}`);
    assert.equal(crossed.status, 404);
    assert.equal(crossed.body.code, 'ALIAS_NOT_FOUND');

    const removed = await send('delete', `/crops/${crop.id}/aliases/${alias.id}`);
    assert.equal(removed.status, 200);
    assert.equal(
      (await query('SELECT 1 FROM crop_aliases WHERE id = $1', [alias.id])).length,
      0,
    );
    const entries = await auditOf('crop', crop.id);
    assert.deepEqual(
      entries.slice(1).map((entry) => [entry.action, entry.old_values, entry.new_values]),
      [
        ['crop.alias_add', null, alias],
        ['crop.alias_remove', alias, null],
      ],
    );
    assert.equal((await send('delete', `/crops/${crop.id}/aliases/${alias.id}`)).status, 404);
  });
});

describe('FR-16b, FR-36g units', () => {
  it('takes the kg factor as text and refuses anything else', async () => {
    const base = { code: 'test_ok', name_bn: 'test_একক', name_en: 'test_unit' };
    for (const kg_equivalent of [12.5, '1e3', '0', '-1', '0.123456', '123456789', '', null]) {
      const res = await send('post', '/units', { ...base, kg_equivalent });
      assert.equal(res.status, 422, String(kg_equivalent));
      assert.deepEqual(fieldsIn(res), ['kg_equivalent']);
    }
    for (const code of ['Test', '1abc', 'a-b', 'x'.repeat(41)]) {
      const res = await send('post', '/units', { ...base, code, kg_equivalent: '1' });
      assert.deepEqual(fieldsIn(res), ['code'], code);
    }
  });

  it('creates a unit and changes its factor, but never its code', async () => {
    const code = testName('unit');
    const res = await send('post', '/units', {
      code,
      name_bn: 'test_একক',
      name_en: 'test_unit',
      kg_equivalent: '37.3242',
    });
    assert.equal(res.status, 201);
    cleanup.track('units', 'id', res.body.payload.id);
    const unit = res.body.payload;
    assert.equal(unit.kg_equivalent, '37.3242');

    const duplicate = await send('post', '/units', { ...unit, kg_equivalent: '1' });
    assert.equal(duplicate.status, 409);

    assert.equal((await send('patch', `/units/${unit.id}`, { code: 'test_other' })).status, 422);
    const changed = await send('patch', `/units/${unit.id}`, {
      code: 'test_other',
      kg_equivalent: '40',
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.payload.code, code);
    assert.equal(changed.body.payload.kg_equivalent, '40.0000');
    assert.deepEqual((await auditOf('unit', unit.id)).at(-1).new_values, {
      kg_equivalent: '40.0000',
    });
    assert.equal((await send('patch', '/units/2147483647', { name_bn: 'x' })).status, 404);
  });
});

describe('FR-36g districts and upazilas', () => {
  it('renames a district, and refuses a name another district has', async () => {
    try {
      const res = await send('patch', `/districts/${GAZIPUR}`, { name_bn: 'test_গাজীপুর' });
      assert.equal(res.status, 200);
      assert.equal(res.body.payload.name_bn, 'test_গাজীপুর');
      assert.equal(res.body.payload.name_en, gazipurNames.name_en);
      assert.deepEqual((await auditOf('district', GAZIPUR)).at(-1).old_values, {
        name_bn: gazipurNames.name_bn,
      });

      const [dhaka] = await query('SELECT name_en FROM districts WHERE id = $1', [DHAKA]);
      const taken = await send('patch', `/districts/${GAZIPUR}`, { name_en: dhaka.name_en });
      assert.equal(taken.status, 409);
    } finally {
      await restoreGazipur();
    }
    assert.equal((await send('patch', '/districts/999', { name_bn: 'x' })).status, 404);
    assert.equal((await send('patch', '/districts/0', { name_bn: 'x' })).status, 422);
  });

  it('creates an upazila in an existing district; afterwards only its names change', async () => {
    const unknown = await send('post', '/upazilas', {
      district_id: 999,
      name_bn: 'test_x',
      name_en: testName('upazila'),
    });
    assert.equal(unknown.status, 422);
    assert.deepEqual(fieldsIn(unknown), ['district_id']);

    const res = await send('post', '/upazilas', {
      district_id: DHAKA,
      name_bn: 'test_উপজেলা',
      name_en: testName('upazila'),
    });
    assert.equal(res.status, 201);
    cleanup.track('upazilas', 'id', res.body.payload.id);
    const upazila = res.body.payload;
    assert.equal(upazila.district_id, DHAKA);

    const duplicate = await send('post', '/upazilas', {
      district_id: DHAKA,
      name_bn: 'x',
      name_en: upazila.name_en,
    });
    assert.equal(duplicate.status, 409);

    assert.equal(
      (await send('patch', `/upazilas/${upazila.id}`, { district_id: GAZIPUR })).status,
      422,
    );
    const renamed = await send('patch', `/upazilas/${upazila.id}`, {
      district_id: GAZIPUR,
      name_bn: 'test_নতুন',
    });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.payload.district_id, DHAKA);
    assert.equal((await auditOf('upazila', upazila.id)).length, 2);
  });
});

describe('FR-33b, FR-36g markets', () => {
  it('keeps a market and its upazila in one district', async () => {
    const wrong = await send('post', '/markets', {
      name_bn: 'test_বাজার',
      name_en: testName('market'),
      district_id: DHAKA,
      upazila_id: gazipurUpazila.id,
    });
    assert.equal(wrong.status, 422);
    assert.deepEqual(fieldsIn(wrong), ['upazila_id']);

    const market = await createMarket({ upazila_id: dhakaUpazila.id, is_dhaka_reference: true });
    assert.equal(market.is_dhaka_reference, true);
    assert.equal(market.upazila_id, dhakaUpazila.id);

    const moved = await send('patch', `/markets/${market.id}`, { upazila_id: gazipurUpazila.id });
    assert.equal(moved.status, 422);

    const cleared = await send('patch', `/markets/${market.id}`, {
      upazila_id: null,
      is_active: false,
      district_id: GAZIPUR,
    });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.payload.upazila_id, null);
    assert.equal(cleared.body.payload.is_active, false);
    assert.equal(cleared.body.payload.district_id, DHAKA);
    assert.deepEqual((await auditOf('market', market.id)).at(-1).new_values, {
      upazila_id: null,
      is_active: false,
    });

    const missing = await send('patch', '/markets/2147483647', { name_bn: 'x' });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.code, 'MARKET_NOT_FOUND');
  });

  it('defaults to no upazila and not a Dhaka reference', async () => {
    const market = await createMarket();
    assert.equal(market.upazila_id, null);
    assert.equal(market.is_dhaka_reference, false);
    assert.equal(market.is_active, true);
  });
});
