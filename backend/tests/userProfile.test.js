import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { api, closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import {
  as,
  createBuyerProfile,
  createFarmerProfile,
  createLoggedInUser,
  createUpazila,
} from './helpers/data.js';

const cleanup = createCleanup();

after(async () => {
  try {
    await cleanup.run();
  } finally {
    await closePool();
  }
});

const userRow = async (id) =>
  (
    await query(
      `SELECT email, role, account_status, full_name, mobile_number, preferred_language
         FROM users WHERE id = $1`,
      [id],
    )
  )[0];

describe('FR-3f GET /users/me', () => {
  it('needs a login', async () => {
    const res = await api().get('/api/v1/users/me');

    assert.equal(res.status, 401);
    assert.equal(res.body.code, 'UNAUTHENTICATED');
  });

  it('returns only the caller, with empty profiles for a general user', async () => {
    const user = await createLoggedInUser(cleanup);
    await createLoggedInUser(cleanup);

    const res = await as(user, 'get', '/users/me');

    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    const { payload } = res.body;
    assert.equal(payload.id, user.id);
    assert.equal(payload.email, user.email);
    assert.equal(payload.role, 'general_user');
    assert.equal(payload.account_status, 'active');
    assert.equal(payload.mobile_number, null);
    assert.deepEqual(payload.permissions, []);
    assert.equal(payload.farmer_profile, null);
    assert.equal(payload.buyer_profile, null);
    assert.equal(payload.latest_application, null);
    assert.ok(!('password_hash' in payload));
    assert.ok(!('google_sub' in payload));
  });

  it('FR-35e includes the profiles and the newest application', async () => {
    const upazila = await createUpazila(cleanup);
    const user = await createLoggedInUser(cleanup, { role: 'farmer' });
    await createFarmerProfile(cleanup, user.id, upazila);
    const [address] = await query(
      `INSERT INTO addresses (user_id, district_id, upazila_id, address_line)
       VALUES ($1, $2, $3, 'test_road') RETURNING id`,
      [user.id, upazila.district_id, upazila.id],
    );
    const buyerApplication = await createBuyerProfile(cleanup, user.id, address.id);

    const { payload } = (await as(user, 'get', '/users/me')).body;

    assert.equal(payload.farmer_profile.upazila_id, upazila.id);
    assert.equal(payload.buyer_profile.address_id, address.id);
    assert.equal(payload.latest_application.id, buyerApplication);
    assert.equal(payload.latest_application.kind, 'buyer');
    assert.equal(payload.latest_application.status, 'approved');
  });
});

describe('FR-1e, FR-39a PATCH /users/me', () => {
  it('validates the body', async () => {
    const user = await createLoggedInUser(cleanup);
    const before = await userRow(user.id);

    for (const body of [
      {},
      { email: 'test_other@example.test' },
      { full_name: '' },
      { full_name: null },
      { full_name: ['test_a'] },
      { full_name: 'x'.repeat(101) },
      { mobile_number: '12345' },
      { mobile_number: '' },
      { mobile_number: 1700000000 },
      { preferred_language: 'fr' },
    ]) {
      const res = await as(user, 'patch', '/users/me').send(body);

      assert.equal(res.status, 422, JSON.stringify(body).slice(0, 80));
    }
    assert.deepEqual(await userRow(user.id), before);
  });

  it('changes name, mobile number and language, and null clears the number', async () => {
    const user = await createLoggedInUser(cleanup);

    const res = await as(user, 'patch', '/users/me').send({
      full_name: '  test_নতুন নাম ',
      mobile_number: '01800000000',
      preferred_language: 'bn',
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.payload.full_name, 'test_নতুন নাম');
    assert.equal(res.body.payload.mobile_number, '01800000000');
    assert.equal(res.body.payload.preferred_language, 'bn');

    const cleared = await as(user, 'patch', '/users/me').send({ mobile_number: null });
    assert.equal(cleared.status, 200);
    const row = await userRow(user.id);
    assert.equal(row.mobile_number, null);
    assert.equal(row.full_name, 'test_নতুন নাম');
  });

  it('FR-2c never changes email, role or status, and touches only the caller', async () => {
    const user = await createLoggedInUser(cleanup);
    const other = await createLoggedInUser(cleanup);
    const before = await userRow(other.id);

    const res = await as(user, 'patch', '/users/me').send({
      id: other.id,
      email: other.email,
      role: 'admin',
      account_status: 'banned',
      full_name: 'test_changed',
    });

    assert.equal(res.status, 200);
    const row = await userRow(user.id);
    assert.equal(row.email, user.email);
    assert.equal(row.role, 'general_user');
    assert.equal(row.account_status, 'active');
    assert.equal(row.full_name, 'test_changed');
    assert.deepEqual(await userRow(other.id), before);
  });
});
