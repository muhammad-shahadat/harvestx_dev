import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { closePool, createCleanup } from './helpers/index.js';
import {
  activeSessions,
  createUser,
  login,
  PASSWORD,
  post,
  postWithCookie,
  query,
} from './helpers/auth.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';

const cleanup = createCleanup();

beforeEach(() => resetRateLimits());

after(async () => {
  try {
    await cleanup.run();
  } finally {
    await closePool();
  }
});

// Moves a user's sessions into the past, keeping the times equal to each other.
const ageSessions = (userId) =>
  query(
    `UPDATE user_sessions
        SET created_at = created_at - interval '1 minute',
            revoked_at = revoked_at - interval '1 minute'
      WHERE user_id = $1`,
    [userId],
  );

describe('FR-1b login', () => {
  it('validates the body', async () => {
    const res = await post('/login', { email: 'nope' });

    assert.equal(res.status, 422);
  });

  it('returns an access token and a protected refresh cookie, without the mobile number', async () => {
    const user = await createUser(cleanup);

    const { res, cookie } = await login(user.email.toUpperCase());

    assert.equal(res.status, 200);
    assert.equal(res.body.payload.expires_in, 900);
    assert.equal(res.body.payload.user.id, user.id);
    assert.ok(!('mobile_number' in res.body.payload.user));
    assert.ok(!('password_hash' in res.body.payload.user));
    for (const flag of [/HttpOnly/, /Secure/, /SameSite=Strict/, /Path=\/api\/v1\/auth/]) {
      assert.match(cookie, flag);
    }

    const [session] = await query(
      'SELECT refresh_token_hash FROM user_sessions WHERE user_id = $1',
      [user.id],
    );
    assert.ok(!cookie.includes(session.refresh_token_hash));
    const [row] = await query('SELECT last_login_at FROM users WHERE id = $1', [user.id]);
    assert.ok(row.last_login_at);
  });

  it('answers a wrong password and an unknown address the same way', async () => {
    const user = await createUser(cleanup);

    const wrong = await post('/login', { email: user.email, password: 'wrong password' });
    const unknown = await post('/login', {
      email: 'test_nobody@example.test',
      password: PASSWORD,
    });

    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.code, 'INVALID_CREDENTIALS');
    assert.deepEqual(wrong.body, unknown.body);
  });

  it('refuses a Google-only account with the same answer', async () => {
    const user = await createUser(cleanup, { googleOnly: true });

    const { res } = await login(user.email);

    assert.equal(res.body.code, 'INVALID_CREDENTIALS');
  });

  it('FR-36e: refuses unverified, banned and deactivated accounts, allows suspended', async () => {
    const expected = [
      ['pending_email_verification', 403, 'EMAIL_NOT_VERIFIED'],
      ['banned', 403, 'ACCOUNT_BANNED'],
      ['deactivated', 403, 'ACCOUNT_DEACTIVATED'],
      ['suspended', 200, undefined],
    ];

    for (const [status, httpStatus, code] of expected) {
      const user = await createUser(cleanup, { status });
      const { res } = await login(user.email);

      assert.equal(res.status, httpStatus, status);
      assert.equal(res.body.code, code, status);

      // A wrong password must not reveal the state.
      const wrong = await post('/login', { email: user.email, password: 'wrong password' });
      assert.equal(wrong.body.code, 'INVALID_CREDENTIALS', status);
    }
  });
});

describe('refresh', () => {
  it('rotates the token', async () => {
    const user = await createUser(cleanup);
    const { cookie } = await login(user.email);

    const first = await postWithCookie('/refresh', cookie);

    assert.equal(first.status, 200);
    assert.ok(first.body.payload.access_token);
    const rotated = first.headers['set-cookie'][0];
    assert.notEqual(rotated.split(';')[0], cookie.split(';')[0]);
    assert.equal((await postWithCookie('/refresh', rotated)).status, 200);
    assert.equal(await activeSessions(user.id), 1);
  });

  it('refuses a missing or unknown cookie', async () => {
    const missing = await post('/refresh');
    const unknown = await postWithCookie('/refresh', 'refresh_token=unknown');

    assert.equal(missing.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(unknown.body.code, 'INVALID_REFRESH_TOKEN');
  });

  it('revokes every session when a rotated token is used again later', async () => {
    const user = await createUser(cleanup);
    const stolen = (await login(user.email)).cookie;
    await login(user.email);
    await postWithCookie('/refresh', stolen);
    await ageSessions(user.id);

    const replay = await postWithCookie('/refresh', stolen);

    assert.equal(replay.status, 401);
    assert.equal(await activeSessions(user.id), 0);
  });

  it('only refuses a reuse within the grace period', async () => {
    const user = await createUser(cleanup);
    const { cookie } = await login(user.email);
    await postWithCookie('/refresh', cookie);

    const replay = await postWithCookie('/refresh', cookie);

    assert.equal(replay.status, 401);
    assert.equal(await activeSessions(user.id), 1);
  });

  it('gives one success when the same token is used twice at once', async () => {
    const user = await createUser(cleanup);
    const { cookie } = await login(user.email);

    const results = await Promise.all([
      postWithCookie('/refresh', cookie),
      postWithCookie('/refresh', cookie),
    ]);

    assert.deepEqual(results.map((res) => res.status).sort(), [200, 401]);
    assert.equal(await activeSessions(user.id), 1);
  });

  it('keeps newer sessions when a logged-out cookie is used again', async () => {
    const user = await createUser(cleanup);
    const old = (await login(user.email)).cookie;
    await postWithCookie('/logout', old);
    await ageSessions(user.id);
    await login(user.email);

    assert.equal((await postWithCookie('/refresh', old)).status, 401);
    assert.equal(await activeSessions(user.id), 1);
  });

  it('refuses an expired session and an account banned since login', async () => {
    const expired = await createUser(cleanup);
    const expiredCookie = (await login(expired.email)).cookie;
    await query(
      "UPDATE user_sessions SET expires_at = now() - interval '1 minute' WHERE user_id = $1",
      [expired.id],
    );
    const banned = await createUser(cleanup);
    const bannedCookie = (await login(banned.email)).cookie;
    await query("UPDATE users SET account_status = 'banned' WHERE id = $1", [banned.id]);

    assert.equal((await postWithCookie('/refresh', expiredCookie)).status, 401);
    assert.equal((await postWithCookie('/refresh', bannedCookie)).status, 401);
    assert.equal(await activeSessions(banned.id), 0);
  });

  it('refuses a foreign Origin and accepts a listed one', async () => {
    const user = await createUser(cleanup);
    const { cookie } = await login(user.email);

    const foreign = await postWithCookie('/refresh', cookie).set('Origin', 'http://evil.test');
    const logout = await postWithCookie('/logout', cookie).set('Origin', 'http://evil.test');

    assert.equal(foreign.status, 403);
    assert.equal(foreign.body.code, 'ORIGIN_NOT_ALLOWED');
    assert.equal(logout.status, 403);
    assert.equal(await activeSessions(user.id), 1);
    const listed = await postWithCookie('/refresh', cookie).set('Origin', 'http://app.test');
    assert.equal(listed.status, 200);
  });
});

describe('FR-1c logout', () => {
  it("revokes only this session and leaves another user's alone", async () => {
    const user = await createUser(cleanup);
    const other = await createUser(cleanup);
    const here = (await login(user.email)).cookie;
    await login(user.email);
    await login(other.email);

    const res = await postWithCookie('/logout', here);

    assert.equal(res.status, 200);
    assert.match(res.headers['set-cookie'][0], /^refresh_token=;/);
    assert.equal(await activeSessions(user.id), 1);
    assert.equal(await activeSessions(other.id), 1);
    assert.equal((await postWithCookie('/refresh', here)).status, 401);
  });

  it('succeeds without a cookie', async () => {
    assert.equal((await post('/logout')).status, 200);
  });
});
