import {
  EMAIL_VERIFY_TTL_SECONDS,
  PASSWORD_RESET_TTL_SECONDS,
  REFRESH_REUSE_GRACE_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
} from '../config/auth.js';
import {
  consumeAuthToken,
  findAuthTokenUserId,
  insertAuthToken,
  invalidateAuthTokens,
} from '../models/authTokenModel.js';
import {
  findUserByEmail,
  findUserByGoogleSub,
  insertGoogleUser,
  insertUser,
  linkGoogleAccount,
  lockUserById,
  markEmailVerified,
  updateLastLogin,
  updatePasswordHash,
} from '../models/userModel.js';
import {
  findSessionUserId,
  insertSession,
  isRotatedTokenReplay,
  revokeActiveSession,
  revokeAllSessions,
} from '../models/userSessionModel.js';
import { createRandomToken, hashToken } from '../utils/tokens.js';

// Every function runs inside the caller's transaction and locks the user row before touching
// that user's tokens or sessions. The single order prevents deadlocks, and stops a refresh
// from creating a session that a password reset running at the same time would miss.

const LOGIN_REFUSALS = {
  pending_email_verification: 'EMAIL_NOT_VERIFIED',
  banned: 'ACCOUNT_BANNED',
  deactivated: 'ACCOUNT_DEACTIVATED',
};

// Suspended accounts may log in; what they may not do is checked per action (FR-2e).
export const loginRefusalFor = (accountStatus) => LOGIN_REFUSALS[accountStatus] ?? null;

const VERIFICATION = {
  purpose: 'email_verify',
  kind: 'verify_email',
  ttlSeconds: EMAIL_VERIFY_TTL_SECONDS,
};

const RESET = {
  purpose: 'password_reset',
  kind: 'password_reset',
  ttlSeconds: PASSWORD_RESET_TTL_SECONDS,
};

// Older links of the same purpose stop working, so only the newest email counts.
const issueEmailToken = async (client, user, { purpose, kind, ttlSeconds }) => {
  const token = createRandomToken();
  await invalidateAuthTokens(client, user.id, purpose);
  await insertAuthToken(client, {
    userId: user.id,
    purpose,
    tokenHash: hashToken(token),
    ttlSeconds,
  });
  return { to: user.email, kind, language: user.preferred_language, token };
};

const lockUserByEmail = async (client, email) => {
  const found = await findUserByEmail(client, email);
  return found && lockUserById(client, found.id);
};

// FR-1g: an address that already has an account is left exactly as it is. Replacing its
// password here would let a stranger take over a registration awaiting verification.
export const registerUser = async (client, data) => {
  const user = await insertUser(client, data);
  if (user) {
    return issueEmailToken(client, user, VERIFICATION);
  }
  const existing = await findUserByEmail(client, data.email);
  return (
    existing && {
      to: existing.email,
      kind: 'already_registered',
      language: existing.preferred_language,
    }
  );
};

export const resendVerification = async (client, email) => {
  const user = await lockUserByEmail(client, email);
  if (user?.account_status !== 'pending_email_verification') {
    return null;
  }
  return issueEmailToken(client, user, VERIFICATION);
};

export const requestPasswordReset = async (client, email) => {
  const user = await lockUserByEmail(client, email);
  if (!user || ['banned', 'deactivated'].includes(user.account_status)) {
    return null;
  }
  if (!user.password_hash) {
    return { to: user.email, kind: 'use_google', language: user.preferred_language };
  }
  return issueEmailToken(client, user, RESET);
};

const useEmailToken = async (client, token, purpose) => {
  const tokenHash = hashToken(token);
  const userId = await findAuthTokenUserId(client, tokenHash, purpose);
  if (!userId) {
    return null;
  }
  await lockUserById(client, userId);
  const consumed = await consumeAuthToken(client, { userId, tokenHash, purpose });
  return consumed ? userId : null;
};

export const verifyEmail = async (client, token) => {
  const userId = await useEmailToken(client, token, 'email_verify');
  if (!userId) {
    return false;
  }
  await markEmailVerified(client, userId);
  return true;
};

export const resetPassword = async (client, token, passwordHash) => {
  const userId = await useEmailToken(client, token, 'password_reset');
  if (!userId) {
    return false;
  }
  await updatePasswordHash(client, userId, passwordHash);
  // The link reached this mailbox, which proves the same thing as verification.
  await markEmailVerified(client, userId);
  await invalidateAuthTokens(client, userId, 'password_reset');
  await revokeAllSessions(client, userId);
  return true;
};

const createSession = async (client, userId, device) => {
  const refreshToken = createRandomToken();
  await insertSession(client, {
    userId,
    tokenHash: hashToken(refreshToken),
    userAgent: device.userAgent,
    ip: device.ip,
    ttlSeconds: REFRESH_TOKEN_TTL_SECONDS,
  });
  return refreshToken;
};

const startSession = async (client, user, device) => {
  const refreshToken = await createSession(client, user.id, device);
  await updateLastLogin(client, user.id);
  return { user, refreshToken };
};

// The password was compared before the transaction, to keep bcrypt out of it. Under the lock,
// confirm that the hash compared is still the current one.
export const openSession = async (client, { userId, checkedHash, device }) => {
  const user = await lockUserById(client, userId);
  if (!user || user.password_hash !== checkedHash) {
    return { refusal: 'INVALID_CREDENTIALS' };
  }
  const refusal = loginRefusalFor(user.account_status);
  if (refusal) {
    return { refusal };
  }
  return startSession(client, user, device);
};

// The Google account id is checked first: it stays the same when the Google address changes.
const lockGoogleMatch = async (client, { sub, email }) => {
  const found =
    (await findUserByGoogleSub(client, sub)) ?? (await findUserByEmail(client, email));
  return found && lockUserById(client, found.id);
};

// FR-1a, FR-1g. `identity` comes from a verified ID token. A refusal is returned before
// anything is written.
export const signInWithGoogle = async (client, { identity, preferredLanguage, device }) => {
  const { sub, email, fullName } = identity;
  let user = await lockGoogleMatch(client, identity);

  if (!user) {
    const created = await insertGoogleUser(client, {
      email,
      googleSub: sub,
      fullName,
      preferredLanguage,
    });
    if (created) {
      return { ...(await startSession(client, created, device)), isNewUser: true };
    }
    // Another request created the account while this one was inserting.
    user = await lockGoogleMatch(client, identity);
  }

  const refusal = loginRefusalFor(user.account_status);
  // A pending account is not refused: Google has just proved the address.
  if (refusal && refusal !== 'EMAIL_NOT_VERIFIED') {
    return { refusal };
  }
  if (user.google_sub === sub) {
    return startSession(client, user, device);
  }
  if (user.google_sub) {
    return { refusal: 'GOOGLE_ACCOUNT_MISMATCH' };
  }

  const wasUnverified = !user.email_verified_at;
  const linked = await linkGoogleAccount(client, user.id, sub);
  if (wasUnverified) {
    // Whoever registered the unverified account must keep no way in.
    await invalidateAuthTokens(client, user.id, 'email_verify');
    await invalidateAuthTokens(client, user.id, 'password_reset');
    await revokeAllSessions(client, user.id);
  }
  return startSession(client, linked, device);
};

// Returns null instead of throwing: the revocations made here must be committed.
export const rotateSession = async (client, { refreshToken, device }) => {
  const tokenHash = hashToken(refreshToken);
  const userId = await findSessionUserId(client, tokenHash);
  if (!userId) {
    return null;
  }
  const user = await lockUserById(client, userId);

  if (loginRefusalFor(user.account_status)) {
    await revokeAllSessions(client, userId);
    return null;
  }
  if (!(await revokeActiveSession(client, userId, tokenHash))) {
    if (await isRotatedTokenReplay(client, userId, tokenHash, REFRESH_REUSE_GRACE_SECONDS)) {
      await revokeAllSessions(client, userId);
    }
    return null;
  }
  return { user, refreshToken: await createSession(client, userId, device) };
};

export const closeSession = async (client, refreshToken) => {
  const tokenHash = hashToken(refreshToken);
  const userId = await findSessionUserId(client, tokenHash);
  if (!userId) {
    return;
  }
  await lockUserById(client, userId);
  await revokeActiveSession(client, userId, tokenHash);
};
