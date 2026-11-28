import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { closePool, createCleanup } from './helpers/index.js';
import { createUser, query } from './helpers/auth.js';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { env } from '../src/config/env.js';
import { authenticate } from '../src/middlewares/authenticate.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';
import { signAccessToken } from '../src/utils/tokens.js';

const cleanup = createCleanup();

// No step 2 endpoint needs a login, so the guard is tested on its own route.
const app = express();
app.get('/me', authenticate, (req, res) => res.json(req.user));
app.use(errorHandler);

const get = (token) => {
  const call = request(app).get('/me');
  return token ? call.set('Authorization', `Bearer ${token}`) : call;
};

const sign = (userId, { secret = env.jwtAccessSecret, ...options } = {}) =>
  jwt.sign({}, secret, {
    algorithm: 'HS256',
    subject: userId,
    issuer: env.jwtIssuer,
    audience: env.jwtAudience,
    expiresIn: 60,
    ...options,
  });

after(async () => {
  try {
    await cleanup.run();
  } finally {
    await closePool();
  }
});

describe('FR-2b authenticate', () => {
  it('refuses a missing, forged or wrongly issued token', async () => {
    const user = await createUser(cleanup);
    const bad = {
      missing: undefined,
      garbage: 'abc.def.ghi',
      secret: sign(user.id, { secret: 'x'.repeat(64) }),
      algorithm: sign(user.id, { algorithm: 'HS512' }),
      issuer: sign(user.id, { issuer: 'someone-else' }),
      audience: sign(user.id, { audience: 'someone-else' }),
      expired: sign(user.id, { expiresIn: -10 }),
      subject: sign('not-a-uuid'),
      unknownUser: sign('00000000-0000-4000-8000-000000000000'),
    };

    for (const [name, token] of Object.entries(bad)) {
      const res = await get(token);
      assert.equal(res.status, 401, name);
      assert.equal(res.body.code, 'UNAUTHENTICATED', name);
    }
  });

  it('loads role, status and permissions from the database on every request', async () => {
    const user = await createUser(cleanup, { role: 'admin' });
    const token = signAccessToken(user.id);
    assert.deepEqual((await get(token)).body, {
      id: user.id,
      role: 'admin',
      account_status: 'active',
      permissions: [],
    });

    await query("INSERT INTO staff_permissions (user_id, permission) VALUES ($1, 'reports')", [
      user.id,
    ]);
    await query("UPDATE users SET account_status = 'suspended' WHERE id = $1", [user.id]);

    const res = await get(token);
    assert.equal(res.status, 200);
    assert.equal(res.body.account_status, 'suspended');
    assert.deepEqual(res.body.permissions, ['reports']);
  });

  it('refuses a valid token once the account may not log in', async () => {
    const user = await createUser(cleanup);
    const token = signAccessToken(user.id);

    for (const status of ['banned', 'deactivated', 'pending_email_verification']) {
      await query('UPDATE users SET account_status = $2 WHERE id = $1', [user.id, status]);
      assert.equal((await get(token)).status, 401, status);
    }
  });
});
