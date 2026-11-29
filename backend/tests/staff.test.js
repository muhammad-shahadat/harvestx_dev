import { api, closePool, createCleanup } from './helpers/index.js';
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  activeSessions,
  login,
  mailTo,
  PASSWORD,
  post,
  query,
  tokenIn,
} from './helpers/auth.js';
import { as } from './helpers/data.js';
import {
  auditFor,
  createAccount,
  createAdmin,
  REASON,
  retireTestAccounts,
  staffEmail,
} from './helpers/staff.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { hashPassword } from '../src/utils/password.js';

const cleanup = createCleanup();
let admin;

const newStaff = (overrides = {}) => {
  const email = overrides.email ?? staffEmail('invite');
  cleanup.track('users', 'email', email);
  return {
    email,
    full_name: 'test_staff member',
    role: 'logistics_operator',
    permissions: ['logistics'],
    preferred_language: 'en',
    ...overrides,
  };
};

const create = (user, body) => as(user, 'post', '/admin/staff').send(body);
const setPermissions = (user, id, permissions) =>
  as(user, 'put', `/admin/staff/${id}/permissions`).send({ permissions });
const deactivate = (user, id) =>
  as(user, 'post', `/admin/staff/${id}/deactivate`).send({ reason: REASON });
const reactivate = (user, id) => as(user, 'post', `/admin/staff/${id}/reactivate`).send({});

const statusOf = async (id) =>
  (await query('SELECT account_status FROM users WHERE id = $1', [id]))[0].account_status;

before(async () => {
  await retireTestAccounts();
  admin = await createAdmin(['user_management']);
});
beforeEach(resetRateLimits);

after(async () => {
  try {
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-36f staff accounts: access', () => {
  it('is for administrators with user_management only (FR-2b)', async () => {
    const target = await createAdmin([], { cleanup });
    const refused = [
      await createAccount({ cleanup }),
      await createAdmin(['settings'], { cleanup }),
      await createAccount({
        cleanup,
        role: 'logistics_operator',
        permissions: ['user_management'],
      }),
    ];
    for (const user of refused) {
      for (const res of [
        await as(user, 'get', '/admin/staff'),
        await create(user, {}),
        await setPermissions(user, target.id, []),
        await deactivate(user, target.id),
        await reactivate(user, target.id),
      ]) {
        assert.equal(res.status, 403);
      }
    }
    assert.equal((await api().get('/api/v1/admin/staff')).status, 401);
  });

  it('lists staff with their permissions', async () => {
    const res = await as(admin, 'get', '/admin/staff?limit=100');
    assert.equal(res.status, 200);
    // Newest first, so the admin made for this file is on the first page.
    const item = res.body.payload.items.find((row) => row.id === admin.id);
    assert.deepEqual(item.permissions, ['user_management']);
    assert.ok(!('password_hash' in item));
    assert.ok(res.body.payload.items.every((row) => ['admin', 'logistics_operator'].includes(row.role)));
  });
});

describe('FR-2d creating staff', () => {
  it('validates the body', async () => {
    const bad = [
      {},
      newStaff({ role: 'farmer' }),
      newStaff({ permissions: ['everything'] }),
      newStaff({ permissions: 'logistics' }),
      newStaff({ mobile_number: '123' }),
    ];
    for (const body of bad) {
      assert.equal((await create(admin, body)).status, 422, JSON.stringify(body));
    }
  });

  it('invites by email; setting the password activates the account', async () => {
    const body = newStaff({ permissions: ['logistics', 'reports', 'reports'] });
    const res = await create(admin, body);
    assert.equal(res.status, 201);
    const staff = res.body.payload;
    assert.equal(staff.role, 'logistics_operator');
    assert.equal(staff.account_status, 'pending_email_verification');
    assert.deepEqual(staff.permissions, ['logistics', 'reports']);

    const [mail] = mailTo(body.email);
    assert.match(mail.subject, /staff password/);
    const reset = await post('/reset-password', { token: tokenIn(mail), password: PASSWORD });
    assert.equal(reset.status, 200);
    const session = await login(body.email);
    assert.equal(session.res.status, 200);
    assert.equal(session.res.body.payload.user.role, 'logistics_operator');

    const [entry] = await auditFor(staff.id);
    assert.equal(entry.action, 'staff.create');
    assert.equal(entry.actor_id, admin.id);
    assert.deepEqual(entry.new_values.permissions, ['logistics', 'reports']);

    const again = await create(admin, newStaff({ email: body.email.toUpperCase() }));
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'EMAIL_TAKEN');
    assert.equal(mailTo(body.email).length, 1);
  });
});

describe('FR-36f permissions', () => {
  it('replaces the set and audits old and new', async () => {
    const target = await createAdmin(['reports', 'refunds'], { cleanup });
    const res = await setPermissions(admin, target.id, ['refunds', 'payouts']);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.payload.permissions, ['payouts', 'refunds']);

    const [entry] = await auditFor(target.id);
    assert.deepEqual(entry.old_values.permissions, ['refunds', 'reports']);
    assert.deepEqual(entry.new_values.permissions, ['payouts', 'refunds']);

    const emptied = await setPermissions(admin, target.id, []);
    assert.deepEqual(emptied.body.payload.permissions, []);
  });

  it('keeps your own user_management and ignores non-staff accounts', async () => {
    const own = await setPermissions(admin, admin.id.toUpperCase(), ['audit_view']);
    assert.equal(own.status, 409);
    assert.equal(own.body.code, 'CANNOT_REMOVE_OWN_USER_MANAGEMENT');

    const customer = await createAccount({ cleanup });
    for (const id of [customer.id, randomUUID()]) {
      const res = await setPermissions(admin, id, ['reports']);
      assert.equal(res.status, 404);
      assert.equal(res.body.code, 'STAFF_NOT_FOUND');
      assert.equal((await deactivate(admin, id)).status, 404);
      assert.equal((await reactivate(admin, id)).status, 404);
    }
    assert.equal((await setPermissions(admin, 'nope', [])).status, 422);
  });
});

describe('FR-2d deactivating staff', () => {
  it('cannot be done to yourself', async () => {
    const res = await deactivate(admin, admin.id);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'CANNOT_DEACTIVATE_SELF');
  });

  it('ends sessions and access, and reactivation restores them', async () => {
    const target = await createAdmin(['user_management'], {
      passwordHash: await hashPassword(PASSWORD),
    });
    assert.equal((await login(target.email)).res.status, 200);

    const res = await deactivate(admin, target.id);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.account_status, 'deactivated');
    assert.equal(await activeSessions(target.id), 0);
    assert.equal((await as(target, 'get', '/admin/staff')).status, 401);
    assert.equal((await login(target.email)).res.body.code, 'ACCOUNT_DEACTIVATED');
    assert.equal((await deactivate(admin, target.id)).status, 409);

    const back = await reactivate(admin, target.id);
    assert.equal(back.body.payload.account_status, 'active');
    assert.deepEqual(back.body.payload.permissions, ['user_management']);
    assert.equal((await reactivate(admin, target.id)).status, 409);
    assert.deepEqual(
      (await auditFor(target.id)).map((entry) => entry.action),
      ['staff.deactivate', 'staff.reactivate'],
    );
  });

  it('lets only one of two admins deactivate the other', async () => {
    const first = await createAdmin(['user_management']);
    const second = await createAdmin(['user_management']);

    const results = await Promise.all([
      deactivate(first, second.id),
      deactivate(second, first.id),
    ]);
    const statuses = results.map((res) => res.status).sort();
    assert.equal(statuses[0], 200);
    // 403 when both passed the guards, 401 when the loser arrived after the commit.
    assert.ok([401, 403].includes(statuses[1]), String(statuses[1]));
    const after = [await statusOf(first.id), await statusOf(second.id)].sort();
    assert.deepEqual(after, ['active', 'deactivated']);
  });
});
