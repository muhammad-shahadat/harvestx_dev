import createHttpError from 'http-errors';
import { OAuth2Client } from 'google-auth-library';
import { env } from '../config/env.js';

const REQUEST_TIMEOUT_MS = 10_000;
// The library puts this in front of every failure to download Google's signing keys.
const KEY_FETCH_FAILURE = 'Failed to retrieve verification certificates';

let client;

// Checks signature, issuer, audience and expiry.
const verifyWithGoogle = async (idToken) => {
  client ??= new OAuth2Client({
    clientId: env.googleClientId,
    transporterOptions: { timeout: REQUEST_TIMEOUT_MS },
  });
  const ticket = await client.verifyIdToken({ idToken, audience: env.googleClientId });
  return ticket.getPayload();
};

let verifier = verifyWithGoogle;

// Tests replace the verifier with a stub, so they never call Google.
export const setGoogleVerifier = (replacement) => {
  verifier = replacement;
};

const invalidToken = () =>
  createHttpError(401, 'Google sign-in failed; try again', { code: 'INVALID_GOOGLE_TOKEN' });

// Call before opening a transaction: this may wait on the network.
export const verifyGoogleIdToken = async (idToken) => {
  let claims;
  try {
    claims = await verifier(idToken);
  } catch (error) {
    // The library's errors can quote the token, so none of them is logged or kept as a cause.
    if (error?.message?.startsWith(KEY_FETCH_FAILURE)) {
      throw createHttpError(503, 'Google sign-in is unavailable', { code: 'GOOGLE_UNAVAILABLE' });
    }
    throw invalidToken();
  }

  const { sub, email, email_verified: emailVerified, name } = claims ?? {};
  if (typeof sub !== 'string' || !sub || typeof email !== 'string' || !email) {
    throw invalidToken();
  }
  // FR-1g links accounts by address, so an unproven address must not get this far.
  if (emailVerified !== true) {
    throw createHttpError(403, 'Your Google email address is not verified', {
      code: 'GOOGLE_EMAIL_NOT_VERIFIED',
    });
  }
  return { sub, email: email.toLowerCase(), name: typeof name === 'string' ? name : '' };
};
