import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { closePool, createCleanup } from './helpers/index.js';
import {
  activeSessions,
  createUser,
  googleClaims,
  googleToken,
  login,
  mailTo,
  PASSWORD,
  post,
  query,
  refreshCookie,
  testEmail,
  tokenIn,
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

const signIn = (answer, extra = {}) =>
  post('/google', { id_token: googleToken(answer), ...extra });

const rowsFor = (email) =>
  query(
    `SELECT id, email, password_hash, google_sub, email_verified_at, role, account_status,
            full_name, mobile_number, preferred_language, last_login_at
       FROM users
      WHERE email = $1`,
    [email],
  );

const userRow = async (email) => (await rowsFor(email))[0];

// Mail is sent after the response, so give it a moment to reach the stub.
const mailCount = async (email, count) => {
  for (let attempt = 0; attempt < 50 && mailTo(email).length < count; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return mailTo(email);
};

const register = (email) =>
  post('/register', { email, password: PASSWORD, full_name: 'test_user' });

describe('FR-1a Google sign-in: refused requests', () => {
  it('validates the body', async () => {
    for (const body of [
      {},
      { id_token: 42 },
      { id_token: ['a.b.c'] },
      { id_token: 'not-a-jwt' },
      { id_token: `a.b.${'c'.repeat(4096)}` },
      { id_token: 'a.b.c', preferred_language: 'fr' },
    ]) {
      const res = await post('/google', body);

      assert.equal(res.status, 422, JSON.stringify(body).slice(0, 80));
    }
  });

  it('refuses a token that does not verify, without echoing it', async () => {
    const res = await post('/google', { id_token: 'forged.google.token' });

    assert.equal(res.status, 401);
    assert.equal(res.body.code, 'INVALID_GOOGLE_TOKEN');
    assert.ok(!JSON.stringify(res.body).includes('forged'));
    assert.equal(refreshCookie(res), undefined);
  });

  it('refuses a token without an account id or an email', async () => {
    const email = testEmail(cleanup, 'gclaim');

    for (const claims of [
      googleClaims(email, { sub: undefined }),
      googleClaims(email, { email: undefined }),
    ]) {
      const res = await signIn(claims);

      assert.equal(res.status, 401);
      assert.equal(res.body.code, 'INVALID_GOOGLE_TOKEN');
    }
    assert.equal(await userRow(email), undefined);
  });

  it('FR-1g does not link or create when Google has not verified the email', async () => {
    const user = await createUser(cleanup, { status: 'pending_email_verification' });
    const before = await userRow(user.email);
    const unknown = testEmail(cleanup, 'gunver');

    for (const email of [user.email, unknown]) {
      for (const emailVerified of [false, 'true', undefined]) {
        const res = await signIn(googleClaims(email, { email_verified: emailVerified }));

        assert.equal(res.status, 403);
        assert.equal(res.body.code, 'GOOGLE_EMAIL_NOT_VERIFIED');
      }
    }
    assert.deepEqual(await userRow(user.email), before);
    assert.equal(await userRow(unknown), undefined);
  });

  it('answers 503 when the signing keys cannot be fetched', async () => {
    const res = await signIn(new Error('Failed to retrieve verification certificates: timeout'));

    assert.equal(res.status, 503);
    assert.equal(res.body.code, 'GOOGLE_UNAVAILABLE');
  });
});

describe('FR-1a, FR-2c a first Google sign-in', () => {
  it('creates an active general user without a password and opens a session', async () => {
    const email = testEmail(cleanup, 'gnew');
    const claims = googleClaims(email.toUpperCase());

    const res = await signIn(claims);

    assert.equal(res.status, 201);
    assert.equal(res.body.payload.token_type, 'Bearer');
    assert.ok(res.body.payload.access_token);
    assert.ok(!('mobile_number' in res.body.payload.user));
    for (const flag of [/HttpOnly/, /Secure/, /SameSite=Strict/, /Path=\/api\/v1\/auth/]) {
      assert.match(refreshCookie(res), flag);
    }

    const row = await userRow(email);
    assert.equal(row.email, email.toLowerCase());
    assert.equal(row.id, res.body.payload.user.id);
    assert.equal(row.google_sub, claims.sub);
    assert.equal(row.password_hash, null);
    assert.equal(row.role, 'general_user');
    assert.equal(row.account_status, 'active');
    assert.equal(row.full_name, 'test_google user');
    assert.equal(row.preferred_language, 'bn');
    assert.ok(row.email_verified_at);
    assert.ok(row.last_login_at);
    assert.equal(await activeSessions(row.id), 1);
  });

  it('cleans the name, falls back to the email and keeps the requested language', async () => {
    const long = testEmail(cleanup, 'glong');
    const nameless = testEmail(cleanup, 'gnoname');

    await signIn(googleClaims(long, { name: `  test_\u0007${'অ'.repeat(200)}` }), {
      preferred_language: 'en',
    });
    await signIn(googleClaims(nameless, { name: undefined }));

    const row = await userRow(long);
    assert.equal(row.full_name, `test_${'অ'.repeat(95)}`);
    assert.equal(row.preferred_language, 'en');
    assert.equal((await userRow(nameless)).full_name, nameless.split('@')[0].toLowerCase());
  });

  it('signs the same Google account in again, even after its address changed', async () => {
    const email = testEmail(cleanup, 'gagain');
    const moved = testEmail(cleanup, 'gmoved');
    const claims = googleClaims(email);
    const first = await signIn(claims);

    const second = await signIn(claims);
    const third = await signIn({ ...claims, email: moved });

    assert.equal(second.status, 200);
    assert.equal(third.status, 200);
    assert.equal(second.body.payload.user.id, first.body.payload.user.id);
    assert.equal(third.body.payload.user.id, first.body.payload.user.id);
    assert.equal((await userRow(email)).email, email.toLowerCase());
    assert.equal(await userRow(moved), undefined);
  });

  it('FR-1g makes one account from two sign-ins at the same time', async () => {
    const email = testEmail(cleanup, 'grace');
    const claims = googleClaims(email);

    const results = await Promise.all([signIn(claims), signIn(claims)]);

    assert.deepEqual(results.map((res) => res.status).sort(), [200, 201]);
    assert.equal(results[0].body.payload.user.id, results[1].body.payload.user.id);
    assert.equal((await rowsFor(email)).length, 1);
  });
});

describe('FR-1g linking Google to an existing account', () => {
  it('keeps the password and mobile number of a verified account', async () => {
    const user = await createUser(cleanup);
    await query(`UPDATE users SET mobile_number = '01700000000' WHERE id = $1`, [user.id]);
    const before = await userRow(user.email);
    const claims = googleClaims(user.email);

    const res = await signIn(claims);

    assert.equal(res.status, 200);
    assert.equal(res.body.payload.user.id, user.id);
    const row = await userRow(user.email);
    assert.equal(row.google_sub, claims.sub);
    assert.equal(row.password_hash, before.password_hash);
    assert.equal(row.full_name, before.full_name);
    assert.equal(row.mobile_number, '01700000000');
    assert.equal((await login(user.email)).res.status, 200);
  });

  it('clears the mobile number typed into an unverified account', async () => {
    const email = testEmail(cleanup, 'gmobile');
    await post('/register', {
      email,
      password: PASSWORD,
      full_name: 'test_user',
      mobile_number: '01700000000',
    });
    assert.equal((await userRow(email)).mobile_number, '01700000000');

    const res = await signIn(googleClaims(email));

    assert.equal(res.status, 200);
    assert.equal((await userRow(email)).mobile_number, null);
  });

  it('clears the password and old links of an unverified account', async () => {
    const email = testEmail(cleanup, 'gtakeover');
    await register(email);
    const [verification] = await mailCount(email.toLowerCase(), 1);
    const claims = googleClaims(email);

    const res = await signIn(claims);

    assert.equal(res.status, 200);
    const row = await userRow(email);
    assert.equal(res.body.payload.user.id, row.id);
    assert.equal(row.google_sub, claims.sub);
    assert.equal(row.password_hash, null);
    assert.equal(row.account_status, 'active');
    assert.ok(row.email_verified_at);
    assert.equal((await rowsFor(email)).length, 1);
    assert.equal((await login(email)).res.status, 401);

    const oldLink = await post('/verify-email', { token: tokenIn(verification) });
    assert.equal(oldLink.status, 400);
    const [unused] = await query(
      'SELECT count(*)::int AS total FROM auth_tokens WHERE user_id = $1 AND used_at IS NULL',
      [row.id],
    );
    assert.equal(unused.total, 0);
    assert.equal(await activeSessions(row.id), 1);
  });

  it('leaves a Google account as it is when someone registers its address', async () => {
    const email = testEmail(cleanup, 'gfirst');
    await signIn(googleClaims(email));
    const before = await userRow(email);

    const res = await register(email);

    assert.equal(res.status, 201);
    await mailCount(email.toLowerCase(), 1);
    assert.deepEqual(await rowsFor(email), [before]);
  });

  it('refuses a second Google account for a linked address', async () => {
    const email = testEmail(cleanup, 'gtwo');
    const claims = googleClaims(email);
    await signIn(claims);

    const res = await signIn(googleClaims(email));

    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'GOOGLE_ACCOUNT_MISMATCH');
    assert.equal(refreshCookie(res), undefined);
    assert.equal((await userRow(email)).google_sub, claims.sub);
  });

  it('FR-36e links nothing to a banned or deactivated account', async () => {
    for (const [status, code] of [
      ['banned', 'ACCOUNT_BANNED'],
      ['deactivated', 'ACCOUNT_DEACTIVATED'],
    ]) {
      const user = await createUser(cleanup, { status });
      const before = await userRow(user.email);

      const res = await signIn(googleClaims(user.email));

      assert.equal(res.status, 403);
      assert.equal(res.body.code, code);
      assert.deepEqual(await userRow(user.email), before);
      assert.equal(await activeSessions(user.id), 0);
    }
  });

  it('FR-36e refuses a Google account that was banned after it was created', async () => {
    const email = testEmail(cleanup, 'gbanned');
    const claims = googleClaims(email);
    await signIn(claims);
    await query(`UPDATE users SET account_status = 'banned' WHERE email = $1`, [email]);

    const res = await signIn(claims);

    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'ACCOUNT_BANNED');
  });

  it('FR-2e lets a suspended user sign in without lifting the suspension', async () => {
    const user = await createUser(cleanup, { status: 'suspended' });

    const res = await signIn(googleClaims(user.email));

    assert.equal(res.status, 200);
    assert.equal(res.body.payload.user.account_status, 'suspended');
    assert.equal((await userRow(user.email)).account_status, 'suspended');
  });
});

describe('FR-1d a Google-only account', () => {
  it('is told to use Google when it asks for a password reset', async () => {
    const email = testEmail(cleanup, 'gforgot');
    await signIn(googleClaims(email));

    await post('/forgot-password', { email });

    const [message] = await mailCount(email.toLowerCase(), 1);
    assert.match(message.text, /Google/);
    assert.equal(tokenIn(message), undefined);
  });
});
