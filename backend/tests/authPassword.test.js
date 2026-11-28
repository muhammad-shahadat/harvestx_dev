import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { closePool, createCleanup } from './helpers/index.js';
import {
  activeSessions,
  createUser,
  login,
  mailTo,
  post,
  postWithCookie,
  query,
  tokenIn,
} from './helpers/auth.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';

const NEW_PASSWORD = 'a brand new password';

const cleanup = createCleanup();

beforeEach(() => resetRateLimits());

after(async () => {
  try {
    await cleanup.run();
  } finally {
    await closePool();
  }
});

const requestReset = async (email) => {
  await post('/forgot-password', { email });
  return tokenIn(mailTo(email).at(-1));
};

describe('FR-1d forgot password', () => {
  it('answers the same for every address and mails only where it should', async () => {
    const active = await createUser(cleanup);
    const google = await createUser(cleanup, { googleOnly: true });
    const banned = await createUser(cleanup, { status: 'banned' });
    const unknown = 'test_nobody@example.test';

    const bodies = [];
    for (const email of [active.email, google.email, banned.email, unknown]) {
      const res = await post('/forgot-password', { email });
      assert.equal(res.status, 200);
      bodies.push(res.body);
    }

    assert.equal(new Set(bodies.map((item) => JSON.stringify(item))).size, 1);
    assert.ok(tokenIn(mailTo(active.email)[0]));
    assert.equal(tokenIn(mailTo(google.email)[0]), undefined);
    assert.match(mailTo(google.email)[0].subject, /Google/);
    assert.equal(mailTo(banned.email).length, 0);
    assert.equal(mailTo(unknown).length, 0);
  });
});

describe('FR-1d reset password', () => {
  it('validates the token and the new password', async () => {
    const res = await post('/reset-password', { token: 'x', password: 'short' });

    assert.equal(res.status, 422);
    assert.deepEqual(res.body.errors.map((error) => error.field).sort(), ['password', 'token']);
  });

  it('changes the password once and revokes every session of that user only', async () => {
    const user = await createUser(cleanup);
    const other = await createUser(cleanup);
    const { cookie } = await login(user.email);
    await login(user.email);
    await login(other.email);
    const token = await requestReset(user.email);

    const res = await post('/reset-password', { token, password: NEW_PASSWORD });

    assert.equal(res.status, 200);
    assert.equal(await activeSessions(user.id), 0);
    assert.equal(await activeSessions(other.id), 1);
    assert.equal((await postWithCookie('/refresh', cookie)).status, 401);
    assert.equal((await login(user.email)).res.status, 401);
    assert.equal((await login(user.email, NEW_PASSWORD)).res.status, 200);

    const reused = await post('/reset-password', { token, password: 'yet another one' });
    assert.equal(reused.status, 400);
    assert.equal(reused.body.code, 'INVALID_OR_EXPIRED_TOKEN');
  });

  it('keeps only the newest link', async () => {
    const user = await createUser(cleanup);
    const older = await requestReset(user.email);
    const newer = await requestReset(user.email);

    assert.equal((await post('/reset-password', { token: older, password: NEW_PASSWORD })).status, 400);
    assert.equal((await post('/reset-password', { token: newer, password: NEW_PASSWORD })).status, 200);
  });

  it('refuses an expired link and a token meant for another purpose', async () => {
    const user = await createUser(cleanup);
    const token = await requestReset(user.email);

    assert.equal((await post('/verify-email', { token })).status, 400);

    await query(
      "UPDATE auth_tokens SET expires_at = now() - interval '1 minute' WHERE user_id = $1",
      [user.id],
    );
    assert.equal((await post('/reset-password', { token, password: NEW_PASSWORD })).status, 400);
  });

  it('activates an account that was still awaiting verification', async () => {
    const user = await createUser(cleanup, { status: 'pending_email_verification' });
    const token = await requestReset(user.email);

    await post('/reset-password', { token, password: NEW_PASSWORD });

    assert.equal((await login(user.email, NEW_PASSWORD)).res.status, 200);
  });
});
