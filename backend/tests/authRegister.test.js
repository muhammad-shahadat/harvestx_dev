import { after, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { closePool, createCleanup } from './helpers/index.js';
import {
  createUser,
  mailTo,
  outbox,
  PASSWORD,
  post,
  query,
  testEmail,
  tokenIn,
} from './helpers/auth.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { setMailTransport } from '../src/services/emailService.js';

const cleanup = createCleanup();

beforeEach(() => resetRateLimits());

after(async () => {
  try {
    await cleanup.run();
  } finally {
    await closePool();
  }
});

const body = (email, extra = {}) => ({
  email,
  password: PASSWORD,
  full_name: 'test_person',
  ...extra,
});

const findUser = async (email) => {
  const [user] = await query(
    `SELECT id, role, account_status, password_hash, email_verified_at, full_name
       FROM users WHERE email = $1`,
    [email],
  );
  return user;
};

const registerAndGetToken = async (label) => {
  const email = testEmail(cleanup, label);
  await post('/register', body(email));
  return { email, token: tokenIn(mailTo(email)[0]) };
};

describe('FR-1b registration', () => {
  it('validates the body and never echoes the password', async () => {
    const res = await post('/register', {
      email: 'not-an-email',
      password: 'short',
      mobile_number: '123',
      preferred_language: 'fr',
    });

    assert.equal(res.status, 422);
    assert.deepEqual(
      res.body.errors.map((error) => error.field).sort(),
      ['email', 'full_name', 'mobile_number', 'password', 'preferred_language'],
    );
    assert.ok(!JSON.stringify(res.body).includes('short'));
  });

  it('rejects a password over 72 bytes, counting bytes and not characters', async () => {
    // 25 Bengali letters are 75 bytes.
    const res = await post('/register', body('test_long@example.test', { password: 'ক'.repeat(25) }));

    assert.equal(res.status, 422);
    assert.equal(res.body.errors[0].field, 'password');
  });

  it('rejects arrays where a string is expected', async () => {
    const res = await post('/register', body(['a@example.test']));

    assert.equal(res.status, 422);
  });

  it('FR-2c: creates a pending general user whatever role is sent, and stores a hash', async () => {
    const email = testEmail(cleanup, 'register');

    const res = await post(
      '/register',
      body(email.toUpperCase(), { role: 'admin', account_status: 'active' }),
    );

    assert.equal(res.status, 201);
    assert.equal(res.headers['cache-control'], 'no-store');
    const user = await findUser(email);
    assert.equal(user.role, 'general_user');
    assert.equal(user.account_status, 'pending_email_verification');
    assert.match(user.password_hash, /^\$2[aby]\$12\$/);

    const [message] = mailTo(email);
    const [row] = await query('SELECT token_hash FROM auth_tokens WHERE user_id = $1', [user.id]);
    assert.notEqual(row.token_hash, tokenIn(message));
  });

  it('FR-1g: answers the same for a taken address and changes nothing', async () => {
    const fresh = await post('/register', body(testEmail(cleanup, 'fresh')));
    const existing = await createUser(cleanup);
    const before = await findUser(existing.email);

    const taken = await post(
      '/register',
      body(existing.email, { password: 'another password', full_name: 'someone else' }),
    );

    assert.equal(taken.status, fresh.status);
    assert.deepEqual(taken.body, fresh.body);
    assert.deepEqual(await findUser(existing.email), before);
    const [message] = mailTo(existing.email);
    assert.equal(tokenIn(message), undefined);
  });

  it('still succeeds when the mail server fails', async () => {
    const logged = mock.method(console, 'error', () => {});
    setMailTransport({
      sendMail: async () => {
        throw Object.assign(new Error('refused for someone'), { code: 'ECONNECTION' });
      },
    });
    try {
      const res = await post('/register', body(testEmail(cleanup, 'smtp')));

      assert.equal(res.status, 201);
      assert.equal(logged.mock.callCount(), 1);
      assert.ok(!logged.mock.calls[0].arguments.join(' ').includes('someone'));
    } finally {
      logged.mock.restore();
      setMailTransport({ sendMail: async (message) => outbox.push(message) });
    }
  });
});

describe('FR-1b email verification', () => {
  it('activates the account once', async () => {
    const { email, token } = await registerAndGetToken('verify');

    const first = await post('/verify-email', { token });
    const second = await post('/verify-email', { token });

    assert.equal(first.status, 200);
    assert.equal(second.status, 400);
    assert.equal(second.body.code, 'INVALID_OR_EXPIRED_TOKEN');
    const user = await findUser(email);
    assert.equal(user.account_status, 'active');
    assert.ok(user.email_verified_at);
  });

  it('lets only one of two simultaneous uses through', async () => {
    const { token } = await registerAndGetToken('race');

    const results = await Promise.all([
      post('/verify-email', { token }),
      post('/verify-email', { token }),
    ]);

    assert.deepEqual(results.map((res) => res.status).sort(), [200, 400]);
  });

  it('refuses an expired token and a badly formed one', async () => {
    const { email, token } = await registerAndGetToken('expired');
    const user = await findUser(email);
    await query(
      "UPDATE auth_tokens SET expires_at = now() - interval '1 minute' WHERE user_id = $1",
      [user.id],
    );

    assert.equal((await post('/verify-email', { token })).status, 400);
    assert.equal((await post('/verify-email', { token: 'x' })).status, 422);
    assert.equal((await findUser(email)).account_status, 'pending_email_verification');
  });

  it('does not lift a ban', async () => {
    const { email, token } = await registerAndGetToken('banned');
    await query("UPDATE users SET account_status = 'banned' WHERE email = $1", [email]);

    await post('/verify-email', { token });

    assert.equal((await findUser(email)).account_status, 'banned');
  });

  it('resend replaces the older link', async () => {
    const { email, token } = await registerAndGetToken('resend');

    const res = await post('/verify-email/resend', { email });

    assert.equal(res.status, 200);
    const newToken = tokenIn(mailTo(email)[1]);
    assert.notEqual(newToken, token);
    assert.equal((await post('/verify-email', { token })).status, 400);
    assert.equal((await post('/verify-email', { token: newToken })).status, 200);
  });

  it('resend answers the same for unknown and verified addresses, and mails neither', async () => {
    const active = await createUser(cleanup);

    const known = await post('/verify-email/resend', { email: active.email });
    const unknown = await post('/verify-email/resend', { email: 'test_nobody@example.test' });

    assert.equal(known.status, 200);
    assert.deepEqual(known.body, unknown.body);
    assert.equal(mailTo(active.email).length, 0);
    assert.equal(mailTo('test_nobody@example.test').length, 0);
  });
});
