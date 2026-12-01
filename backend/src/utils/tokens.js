import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { ACCESS_TOKEN_TTL_SECONDS, JWT_ALGORITHM } from '../config/auth.js';

// 32 random bytes as base64url: 43 characters.
export const createRandomToken = () => randomBytes(32).toString('base64url');

// A fast hash is enough because the token is random; only the hash is stored.
export const hashToken = (token) => createHash('sha256').update(token).digest('hex');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The same checks passport-jwt makes for HTTP, for callers outside Express such as socket.io.
// Returns the user id and expiry, or null for any token we did not issue or that has expired.
export const verifyAccessToken = (token) => {
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) {
    return null;
  }
  try {
    const payload = jwt.verify(token, env.jwtAccessSecret, {
      algorithms: [JWT_ALGORITHM],
      issuer: env.jwtIssuer,
      audience: env.jwtAudience,
      maxAge: ACCESS_TOKEN_TTL_SECONDS,
    });
    if (typeof payload.sub !== 'string' || !UUID.test(payload.sub) || typeof payload.exp !== 'number') {
      return null;
    }
    return { userId: payload.sub, expiresAt: payload.exp * 1000 };
  } catch {
    return null;
  }
};

export const signAccessToken = (userId) =>
  jwt.sign({}, env.jwtAccessSecret, {
    algorithm: JWT_ALGORITHM,
    subject: userId,
    issuer: env.jwtIssuer,
    audience: env.jwtAudience,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  });
