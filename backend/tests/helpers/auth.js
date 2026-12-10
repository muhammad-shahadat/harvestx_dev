import { randomUUID } from 'node:crypto';
import { api, TEST_PREFIX, withTx } from './index.js';
import { setMailTransport } from '../../src/services/emailService.js';
import { setGoogleVerifier } from '../../src/services/googleService.js';
import { hashPassword } from '../../src/utils/password.js';

export const PASSWORD = 'correct horse battery';

// The stub that stands in for SMTP.
export const outbox = [];
setMailTransport({
  sendMail: async (message) => {
    outbox.push(message);
  },
});

// The stub that stands in for Google: it knows only the tokens made here.
const googleTokens = new Map();
setGoogleVerifier(async (idToken) => {
  const answer = googleTokens.get(idToken);
  if (!answer) {
    throw new Error(`Invalid token signature: ${idToken}`);
  }
  if (answer instanceof Error) {
    throw answer;
  }
  return answer;
});

// Pass claims for a token Google would accept, or an Error for the verifier to throw.
export const googleToken = (answer) => {
  const idToken = `stub.${randomUUID()}.signature`;
  googleTokens.set(idToken, answer);
  return idToken;
};

export const googleClaims = (email, overrides = {}) => ({
  sub: `${TEST_PREFIX}${randomUUID()}`,
  email,
  email_verified: true,
  name: 'test_google user',
  ...overrides,
});

export const mailTo =(email) => outbox.filter((message) => message.to === email);

export const tokenIn = (message) => message.text.match(/token=([A-Za-z0-9_-]{43})/)?.[1];

export const testEmail = (cleanup, label) => {
  const email = `${TEST_PREFIX}${label}_${randomUUID().slice(0, 8)}@example.test`;
  cleanup.track('users', 'email', email);
  return email;
};

export const query = async (text, values) =>
  (await withTx((client) => client.query(text, values))).rows;

let passwordHash;

// Writes the row directly, for tests that are not about registration.
export const createUser = async (
  cleanup,
  { status = 'active', role = 'general_user', googleOnly = false } = {},
) => {
  const email = testEmail(cleanup, status.slice(0, 6));
  passwordHash ??= await hashPassword(PASSWORD);
  const [user] = await query(
    `INSERT INTO users (email, password_hash, google_sub, account_status, role, full_name,
                        preferred_language, email_verified_at)
     VALUES ($1, $2, $3, $4, $5, 'test_user', 'en',
             CASE WHEN $6::boolean THEN now() END)
     RETURNING id, email`,
    [
      email,
      googleOnly ? null : passwordHash,
      googleOnly ? randomUUID() : null,
      status,
      role,
      status !== 'pending_email_verification',
    ],
  );
  return user;
};

export const post = (path, body) => api().post(`/api/v1/auth${path}`).send(body);

export const refreshCookie = (res) =>
  res.headers['set-cookie']?.find((cookie) => cookie.startsWith('refresh_token='));

// Secure cookies are not sent back over plain HTTP by an agent, so tests pass them by hand.
export const postWithCookie = (path, cookie) =>
  api().post(`/api/v1/auth${path}`).set('Cookie', cookie.split(';')[0]);

export const login = async (email, password = PASSWORD) => {
  const res = await post('/login', { email, password });
  return { res, cookie: refreshCookie(res), accessToken: res.body.payload?.access_token };
};

export const activeSessions = async (userId) => {
  const [row] = await query(
    'SELECT count(*)::int AS total FROM user_sessions WHERE user_id = $1 AND revoked_at IS NULL',
    [userId],
  );
  return row.total;
};
