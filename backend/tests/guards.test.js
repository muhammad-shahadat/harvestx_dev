import './helpers/index.js';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import {
  requireActiveAccount,
  requirePermission,
  requireRole,
} from '../src/middlewares/authorize.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';

// The guards only read req.user, so no database is needed.
const call = async (guard, user) => {
  const app = express();
  app.get(
    '/',
    (req, res, next) => {
      req.user = user;
      next();
    },
    guard,
    (req, res) => res.json({ ok: true }),
  );
  app.use(errorHandler);
  const res = await request(app).get('/');
  return [res.status, res.body.code];
};

const user = (role, permissions = [], accountStatus = 'active') => ({
  role,
  permissions,
  account_status: accountStatus,
});

describe('FR-2b role and permission guards', () => {
  it('lets only the listed roles through', async () => {
    assert.deepEqual(await call(requireRole('admin'), user('admin')), [200, undefined]);
    for (const role of ['general_user', 'farmer', 'buyer', 'logistics_operator']) {
      assert.deepEqual(await call(requireRole('admin'), user(role)), [403, 'FORBIDDEN'], role);
    }
  });

  it('needs both a staff role and the permission (FR-2d)', async () => {
    const guard = requirePermission('refunds');
    for (const role of ['admin', 'logistics_operator']) {
      assert.deepEqual(await call(guard, user(role, ['refunds'])), [200, undefined], role);
    }
    assert.deepEqual(await call(guard, user('admin', ['payouts'])), [403, 'FORBIDDEN']);
    // A permission row on a non-staff account grants nothing.
    assert.deepEqual(await call(guard, user('farmer', ['refunds'])), [403, 'FORBIDDEN']);
  });

  it('FR-2e refuses a suspended account new activity', async () => {
    assert.deepEqual(await call(requireActiveAccount, user('farmer')), [200, undefined]);
    assert.deepEqual(await call(requireActiveAccount, user('farmer', [], 'suspended')), [
      403,
      'ACCOUNT_SUSPENDED',
    ]);
  });
});
