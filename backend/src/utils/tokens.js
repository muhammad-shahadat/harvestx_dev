import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { ACCESS_TOKEN_TTL_SECONDS, JWT_ALGORITHM } from '../config/auth.js';

// 32 random bytes as base64url: 43 characters.
export const createRandomToken = () => randomBytes(32).toString('base64url');

// A fast hash is enough because the token is random; only the hash is stored.
export const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export const signAccessToken = (userId) =>
  jwt.sign({}, env.jwtAccessSecret, {
    algorithm: JWT_ALGORITHM,
    subject: userId,
    issuer: env.jwtIssuer,
    audience: env.jwtAudience,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  });
