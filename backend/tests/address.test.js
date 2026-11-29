import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { api, closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import {
  as,
  createBuyerProfile,
  createLoggedInUser,
  createUpazila,
  DHAKA,
  GAZIPUR,
} from './helpers/data.js';

const cleanup = createCleanup();
let dhakaUpazila;
let gazipurUpazila;

before(async () => {
  dhakaUpazila = await createUpazila(cleanup, DHAKA);
  gazipurUpazila = await createUpazila(cleanup, GAZIPUR);
});

after(async () => {
  try {
    await cleanup.run();
  } finally {
    await closePool();
  }
});

const addressBody = (extra = {}) => ({
  district_id: DHAKA,
  upazila_id: dhakaUpazila.id,
  address_line: 'test_house 1',
  ...extra,
});

const create = (user, extra) => as(user, 'post', '/users/me/addresses').send(addressBody(extra));

const list = (user, search = '') => as(user, 'get', `/users/me/addresses${search}`);

const rows = (userId) =>
  query(
    `SELECT id, label, district_id, upazila_id, address_line, landmark, purpose, is_default,
            archived_at
       FROM addresses
      WHERE user_id = $1
      ORDER BY created_at, id`,
    [userId],
  );

describe('FR-3g addresses: refused requests', () => {
  it('needs a login', async () => {
    const res = await api().get('/api/v1/users/me/addresses');

    assert.equal(res.status, 401);
  });

  it('validates the body, the id and the paging', async () => {
    const user = await createLoggedInUser(cleanup);

    for (const extra of [
      { district_id: undefined },
      { district_id: 'dhaka' },
      { district_id: 40000 },
      { upazila_id: undefined },
      { upazila_id: 0 },
      { address_line: undefined },
      { address_line: '   ' },
      { address_line: 'x'.repeat(301) },
      { label: 'x'.repeat(51) },
      { label: ['test_a'] },
      { landmark: 'x'.repeat(201) },
      { purpose: 'billing' },
      { is_default: 'yes' },
    ]) {
      const res = await create(user, extra);

      assert.equal(res.status, 422, JSON.stringify(extra).slice(0, 80));
    }
    assert.equal((await as(user, 'patch', '/users/me/addresses/abc').send({})).status, 422);
    assert.equal((await as(user, 'post', '/users/me/addresses/abc/archive')).status, 422);
    assert.equal((await list(user, '?limit=101')).status, 422);
    assert.equal((await list(user, '?page=0')).status, 422);
    assert.deepEqual(await rows(user.id), []);
  });

  it('refuses an upazila that is not in the district', async () => {
    const user = await createLoggedInUser(cleanup);

    const wrong = await create(user, { upazila_id: gazipurUpazila.id });

    assert.equal(wrong.status, 422);
    assert.equal(wrong.body.errors[0].field, 'upazila_id');
    assert.deepEqual(await rows(user.id), []);

    const { id } = (await create(user)).body.payload;
    const patch = (body) => as(user, 'patch', `/users/me/addresses/${id}`).send(body);
    assert.equal((await patch({ district_id: GAZIPUR })).status, 422);
    assert.equal((await patch({ upazila_id: gazipurUpazila.id })).status, 422);
    const moved = await patch({ district_id: GAZIPUR, upazila_id: gazipurUpazila.id });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.payload.upazila_name_en, gazipurUpazila.name_en);
  });
});

describe('FR-3g managing addresses', () => {
  it('creates, lists and updates, without masking (FR-14f)', async () => {
    const user = await createLoggedInUser(cleanup);

    const res = await create(user, {
      label: 'test_home',
      address_line: 'test_call 01700000000 at the gate',
      landmark: '',
    });

    assert.equal(res.status, 201);
    const { payload } = res.body;
    assert.equal(payload.address_line, 'test_call 01700000000 at the gate');
    assert.equal(payload.landmark, null);
    assert.equal(payload.purpose, 'both');
    assert.equal(payload.is_default, false);
    assert.equal(payload.district_name_en, 'Dhaka');
    assert.equal(payload.upazila_name_en, dhakaUpazila.name_en);

    const listed = await list(user);
    assert.deepEqual(listed.body.payload.items, [payload]);
    assert.deepEqual(listed.body.payload.pagination, {
      page: 1,
      limit: 20,
      total: 1,
      total_pages: 1,
    });

    const updated = await as(user, 'patch', `/users/me/addresses/${payload.id}`).send({
      label: null,
      purpose: 'delivery',
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.payload.label, null);
    assert.equal(updated.body.payload.purpose, 'delivery');
    assert.equal(updated.body.payload.address_line, payload.address_line);
  });

  it('keeps one default per user', async () => {
    const user = await createLoggedInUser(cleanup);
    const first = (await create(user, { is_default: true })).body.payload;
    const second = (await create(user, { is_default: true })).body.payload;
    const defaults = async () =>
      (await rows(user.id)).filter((row) => row.is_default).map((row) => row.id);

    assert.deepEqual(await defaults(), [second.id]);
    assert.equal((await list(user)).body.payload.items[0].id, second.id);

    await as(user, 'patch', `/users/me/addresses/${first.id}`).send({ is_default: true });
    assert.deepEqual(await defaults(), [first.id]);
  });

  it('keeps one default when two are created at the same time', async () => {
    const user = await createLoggedInUser(cleanup);

    const results = await Promise.all([
      create(user, { is_default: true }),
      create(user, { is_default: true }),
    ]);

    assert.deepEqual(
      results.map((res) => res.status),
      [201, 201],
    );
    assert.equal((await rows(user.id)).filter((row) => row.is_default).length, 1);
  });

  it('archives instead of deleting', async () => {
    const user = await createLoggedInUser(cleanup);
    const { id } = (await create(user, { is_default: true })).body.payload;

    const res = await as(user, 'post', `/users/me/addresses/${id}/archive`);

    assert.equal(res.status, 200);
    const [row] = await rows(user.id);
    assert.ok(row.archived_at);
    assert.equal(row.is_default, false);
    assert.deepEqual((await list(user)).body.payload.items, []);
    for (const again of [
      as(user, 'post', `/users/me/addresses/${id}/archive`),
      as(user, 'patch', `/users/me/addresses/${id}`).send({ label: 'test_x' }),
    ]) {
      const gone = await again;
      assert.equal(gone.status, 404);
      assert.equal(gone.body.code, 'ADDRESS_NOT_FOUND');
    }
  });

  it('refuses to archive the business address of a buyer', async () => {
    const user = await createLoggedInUser(cleanup, { role: 'buyer' });
    const { id } = (await create(user)).body.payload;
    await createBuyerProfile(cleanup, user.id, id);

    const res = await as(user, 'post', `/users/me/addresses/${id.toUpperCase()}/archive`);

    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'ADDRESS_IN_USE');
    assert.equal((await rows(user.id))[0].archived_at, null);
  });

  it('FR-2e lets a suspended user manage addresses', async () => {
    const user = await createLoggedInUser(cleanup, { status: 'suspended' });

    assert.equal((await create(user)).status, 201);
  });
});

describe('FR-40g addresses belong to one user', () => {
  it("answers 404 for another user's address and leaves it unchanged", async () => {
    const owner = await createLoggedInUser(cleanup);
    const stranger = await createLoggedInUser(cleanup);
    const { id } = (await create(owner, { is_default: true })).body.payload;
    const before = await rows(owner.id);

    for (const attempt of [
      as(stranger, 'patch', `/users/me/addresses/${id}`).send({ address_line: 'test_taken' }),
      as(stranger, 'post', `/users/me/addresses/${id}/archive`),
    ]) {
      const res = await attempt;
      assert.equal(res.status, 404);
      assert.equal(res.body.code, 'ADDRESS_NOT_FOUND');
    }
    assert.deepEqual((await list(stranger)).body.payload.items, []);
    assert.deepEqual(await rows(owner.id), before);
  });

  it('ignores a user_id sent in the body', async () => {
    const user = await createLoggedInUser(cleanup);
    const other = await createLoggedInUser(cleanup);

    const res = await create(user, { user_id: other.id });

    assert.equal(res.status, 201);
    assert.equal((await rows(user.id)).length, 1);
    assert.deepEqual(await rows(other.id), []);
  });
});
