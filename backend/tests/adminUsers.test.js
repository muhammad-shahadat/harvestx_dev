import { api, closePool, createCleanup } from './helpers/index.js';
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { activeSessions, login, PASSWORD, postWithCookie, query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import {
  auditFor,
  createAccount,
  createAdmin,
  REASON,
  retireTestAccounts,
} from './helpers/staff.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { hashPassword } from '../src/utils/password.js';

const cleanup = createCleanup();
let admin;

const restrict = (user, targetId, action, body = { reason: REASON }) =>
  as(user, 'post', `/admin/users/${targetId}/${action}`).send(body);

const restrictions = (userId) =>
  query('SELECT action, reason, actor_id FROM account_restrictions WHERE user_id = $1 ORDER BY id', [
    userId,
  ]);

const notificationTypes = async (userId) =>
  (await query('SELECT type FROM notifications WHERE user_id = $1 ORDER BY id', [userId])).map(
    (row) => row.type,
  );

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

describe('FR-36e admin users: access', () => {
  it('is for administrators with user_management only (FR-2b)', async () => {
    const target = await createAccount({ cleanup });
    const refused = [
      await createAccount({ cleanup }),
      await createAdmin(['audit_view'], { cleanup }),
      await createAccount({
        cleanup,
        role: 'logistics_operator',
        permissions: ['user_management'],
      }),
    ];
    for (const user of refused) {
      for (const res of [
        await as(user, 'get', '/admin/users'),
        await as(user, 'get', `/admin/users/${target.id}`),
        await restrict(user, target.id, 'suspend'),
        await restrict(user, target.id, 'ban'),
        await restrict(user, target.id, 'reinstate'),
      ]) {
        assert.equal(res.status, 403);
        assert.equal(res.body.code, 'FORBIDDEN');
      }
    }
    assert.equal((await api().get('/api/v1/admin/users')).status, 401);
    assert.equal((await restrictions(target.id)).length, 0);
  });
});

describe('FR-36e admin users: list and detail', () => {
  it('filters and searches, without mobile numbers or password hashes', async () => {
    const target = await createAccount({ cleanup, mobileNumber: '01700000000' });
    const search = encodeURIComponent(target.email);
    const res = await as(
      admin,
      'get',
      `/admin/users?q=${search}&role=general_user&status=active`,
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.body.payload.pagination.total, 1);
    const [item] = res.body.payload.items;
    assert.equal(item.id, target.id);
    assert.ok(!('mobile_number' in item));
    assert.ok(!('password_hash' in item));

    const none = await as(admin, 'get', `/admin/users?q=${search}&status=banned`);
    assert.equal(none.body.payload.pagination.total, 0);
  });

  it('treats % and _ in the search text as ordinary characters', async () => {
    const res = await as(admin, 'get', `/admin/users?q=${encodeURIComponent('test_%_user')}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.pagination.total, 0);
  });

  it('shows the mobile number on the detail (FR-1f)', async () => {
    const target = await createAccount({ cleanup, mobileNumber: '01700000000' });
    const res = await as(admin, 'get', `/admin/users/${target.id}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.mobile_number, '01700000000');
    assert.deepEqual(res.body.payload.restrictions, []);
    assert.equal(res.body.payload.farmer_profile, null);
    assert.ok(!('password_hash' in res.body.payload));
  });

  it('validates and answers 404 for an unknown user', async () => {
    for (const path of [
      '/admin/users?role=owner',
      '/admin/users?status=gone',
      '/admin/users?limit=101',
      '/admin/users/not-a-uuid',
    ]) {
      assert.equal((await as(admin, 'get', path)).status, 422, path);
    }
    const missing = await as(admin, 'get', `/admin/users/${randomUUID()}`);
    assert.equal(missing.status, 404);
    assert.equal(missing.body.code, 'USER_NOT_FOUND');
    assert.equal((await restrict(admin, randomUUID(), 'suspend')).status, 404);
  });
});

describe('FR-36e suspend, ban and reinstate', () => {
  it('FR-36h suspends with history, audit and notification, then reinstates', async () => {
    const target = await createAccount();
    assert.equal((await restrict(admin, target.id, 'suspend', {})).status, 422);
    assert.equal((await restrict(admin, target.id, 'suspend', { reason: ' ' })).status, 422);

    const suspended = await restrict(admin, target.id, 'suspend');
    assert.equal(suspended.status, 200);
    assert.equal(suspended.body.payload.account_status, 'suspended');
    // FR-2e: a suspended account can still read.
    assert.equal((await as(target, 'get', '/notifications')).status, 200);
    assert.equal(
      (await restrict(admin, target.id, 'suspend')).body.code,
      'INVALID_ACCOUNT_STATUS',
    );

    const reinstated = await restrict(admin, target.id, 'reinstate');
    assert.equal(reinstated.body.payload.account_status, 'active');
    assert.equal((await restrict(admin, target.id, 'reinstate')).status, 409);

    assert.deepEqual(await restrictions(target.id), [
      { action: 'suspend', reason: REASON, actor_id: admin.id },
      { action: 'reinstate', reason: REASON, actor_id: admin.id },
    ]);
    const entries = await auditFor(target.id);
    assert.deepEqual(
      entries.map((entry) => entry.action),
      ['user.suspend', 'user.reinstate'],
    );
    assert.equal(entries[0].actor_id, admin.id);
    assert.deepEqual(entries[0].old_values, { account_status: 'active' });
    assert.deepEqual(entries[0].new_values, { account_status: 'suspended' });
    assert.deepEqual(await notificationTypes(target.id), [
      'account.suspended',
      'account.reinstated',
    ]);
  });

  it('suspends once when two requests arrive together', async () => {
    const target = await createAccount();
    const results = await Promise.all([
      restrict(admin, target.id, 'suspend'),
      restrict(admin, target.id, 'suspend'),
    ]);
    assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
    assert.equal((await restrictions(target.id)).length, 1);
    assert.equal((await auditFor(target.id)).length, 1);
  });

  it('ban revokes sessions and prevents login', async () => {
    const target = await createAccount({ passwordHash: await hashPassword(PASSWORD) });
    const session = await login(target.email);
    assert.equal(session.res.status, 200);
    assert.equal(await activeSessions(target.id), 1);

    const banned = await restrict(admin, target.id, 'ban');
    assert.equal(banned.status, 200);
    assert.equal(banned.body.payload.account_status, 'banned');

    assert.equal(await activeSessions(target.id), 0);
    assert.equal((await postWithCookie('/refresh', session.cookie)).status, 401);
    assert.equal((await as(target, 'get', '/users/me')).status, 401);
    assert.equal((await login(target.email)).res.body.code, 'ACCOUNT_BANNED');
    assert.deepEqual(await notificationTypes(target.id), ['account.banned']);
  });

  it('FR-1b does not verify an address by lifting a ban', async () => {
    const target = await createAccount({
      status: 'pending_email_verification',
      verified: false,
    });
    assert.equal((await restrict(admin, target.id, 'suspend')).status, 409);
    assert.equal((await restrict(admin, target.id, 'ban')).status, 200);
    const res = await restrict(admin, target.id, 'reinstate');
    assert.equal(res.body.payload.account_status, 'pending_email_verification');
  });

  it('leaves staff accounts to the staff endpoints (FR-36f)', async () => {
    const other = await createAdmin([], { cleanup });
    for (const targetId of [other.id, admin.id]) {
      for (const action of ['suspend', 'ban', 'reinstate']) {
        const res = await restrict(admin, targetId, action);
        assert.equal(res.body.code, 'STAFF_ACCOUNT', action);
      }
    }
  });
});
