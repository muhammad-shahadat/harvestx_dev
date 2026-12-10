import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { api, closePool, createCleanup, testName } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as, createLoggedInUser, createUpazila, DHAKA, GAZIPUR } from './helpers/data.js';

const cleanup = createCleanup();
const inactive = {};
let upazila;
let activeMarketId;
let general;
let plainAdmin;
let masterAdmin;
let notAdmin;

const insert = async (table, text, values) => {
  const [row] = await query(text, values);
  cleanup.track(table, 'id', row.id);
  return row.id;
};

const grant = (userId) =>
  query(`INSERT INTO staff_permissions (user_id, permission) VALUES ($1, 'master_data')`, [
    userId,
  ]);

before(async () => {
  upazila = await createUpazila(cleanup, DHAKA);
  inactive.crops = await insert(
    'crops',
    `INSERT INTO crops (name_bn, name_en, is_active) VALUES ('test_ফসল', $1, false) RETURNING id`,
    [testName('crop')],
  );
  await query(`INSERT INTO crop_aliases (crop_id, alias, lang) VALUES ($1, 'test_alias', 'en')`, [
    inactive.crops,
  ]);
  inactive.units = await insert(
    'units',
    `INSERT INTO units (code, name_bn, name_en, kg_equivalent, is_active)
     VALUES ($1, 'test_একক', 'test_unit', 12.5, false) RETURNING id`,
    [testName('unit')],
  );
  const market = `INSERT INTO markets (name_bn, name_en, district_id, upazila_id, is_active)
                  VALUES ('test_বাজার', $1, $2, $3, $4) RETURNING id`;
  activeMarketId = await insert('markets', market, [testName('market'), DHAKA, upazila.id, true]);
  inactive.markets = await insert('markets', market, [testName('market'), DHAKA, null, false]);

  general = await createLoggedInUser(cleanup);
  plainAdmin = await createLoggedInUser(cleanup, { role: 'admin' });
  masterAdmin = await createLoggedInUser(cleanup, { role: 'admin' });
  await grant(masterAdmin.id);
  // The permission without the admin role must not be enough.
  notAdmin = await createLoggedInUser(cleanup, { role: 'logistics_operator' });
  await grant(notAdmin.id);
});

after(async () => {
  try {
    await cleanup.run();
  } finally {
    await closePool();
  }
});

// The database is shared, so a test row may be on any page.
const allItems = async (user, path, search = '') => {
  const items = [];
  for (let page = 1; ; page += 1) {
    const res = await as(user, 'get', `${path}?limit=100&page=${page}${search}`);
    assert.equal(res.status, 200);
    items.push(...res.body.payload.items);
    if (page >= res.body.payload.pagination.total_pages) {
      assert.equal(items.length, res.body.payload.pagination.total);
      return items;
    }
  }
};

describe('FR-5a, FR-5b districts and upazilas', () => {
  it('needs a login', async () => {
    for (const path of ['/districts', '/districts/18/upazilas', '/crops', '/units', '/markets']) {
      assert.equal((await api().get(`/api/v1${path}`)).status, 401, path);
    }
  });

  it('returns all 64 districts in both languages', async () => {
    const res = await as(general, 'get', '/districts');

    assert.equal(res.status, 200);
    assert.equal(res.body.payload.items.length, 64);
    const dhaka = res.body.payload.items.find((district) => district.id === DHAKA);
    assert.equal(dhaka.name_en, 'Dhaka');
    assert.equal(dhaka.name_bn, 'ঢাকা');
  });

  it('returns the upazilas of one district only', async () => {
    const dhaka = await as(general, 'get', `/districts/${DHAKA}/upazilas`);
    const gazipur = await as(general, 'get', `/districts/${GAZIPUR}/upazilas`);

    assert.ok(dhaka.body.payload.items.some((item) => item.id === upazila.id));
    assert.ok(!gazipur.body.payload.items.some((item) => item.id === upazila.id));
  });

  it('answers 404 for an unknown district and 422 for a bad id', async () => {
    const unknown = await as(general, 'get', '/districts/999/upazilas');

    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.code, 'DISTRICT_NOT_FOUND');
    assert.equal((await as(general, 'get', '/districts/abc/upazilas')).status, 422);
  });
});

describe('FR-9a, FR-9d, FR-33a crops, units and markets', () => {
  it('validates the query', async () => {
    for (const path of [
      '/crops?limit=0',
      '/crops?include_inactive=yes',
      '/units?page=x',
      '/units?limit=101',
      '/markets?district_id=abc',
    ]) {
      assert.equal((await as(general, 'get', path)).status, 422, path);
    }
  });

  it('hides inactive rows from everyone but admins with master_data', async () => {
    for (const table of ['crops', 'units', 'markets']) {
      const sees = async (user, search) =>
        (await allItems(user, `/${table}`, search)).some((item) => item.id === inactive[table]);

      assert.equal(await sees(masterAdmin, ''), false, table);
      assert.equal(await sees(masterAdmin, '&include_inactive=true'), true, table);
      for (const user of [general, plainAdmin, notAdmin]) {
        assert.equal(await sees(user, '&include_inactive=true'), false, table);
      }
    }
  });

  it('returns aliases with crops and the kg factor as a string', async () => {
    const crops = await allItems(masterAdmin, '/crops', '&include_inactive=true');
    const units = await allItems(masterAdmin, '/units', '&include_inactive=true');

    const crop = crops.find((item) => item.id === inactive.crops);
    assert.deepEqual(
      crop.aliases.map(({ alias, lang }) => ({ alias, lang })),
      [{ alias: 'test_alias', lang: 'en' }],
    );
    assert.equal(units.find((item) => item.id === inactive.units).kg_equivalent, '12.5000');
  });

  it('pages the list', async () => {
    const res = await as(general, 'get', '/crops?limit=2&page=2');

    assert.equal(res.body.payload.items.length, 2);
    const { page, limit, total, total_pages } = res.body.payload.pagination;
    assert.deepEqual([page, limit], [2, 2]);
    assert.equal(total_pages, Math.ceil(total / 2));
  });

  it('filters markets by district', async () => {
    const inDhaka = await allItems(general, '/markets', `&district_id=${DHAKA}`);
    const inGazipur = await allItems(general, '/markets', `&district_id=${GAZIPUR}`);

    assert.ok(inDhaka.some((item) => item.id === activeMarketId));
    assert.ok(!inGazipur.some((item) => item.id === activeMarketId));
  });
});
