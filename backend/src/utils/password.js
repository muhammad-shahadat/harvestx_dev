import { randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import { BCRYPT_COST, PASSWORD_MAX_BYTES } from '../config/auth.js';

export const isWithinBcryptLimit = (password) =>
  Buffer.byteLength(password, 'utf8') <= PASSWORD_MAX_BYTES;

export const hashPassword = (password) => bcrypt.hash(password, BCRYPT_COST);

let dummyHash;

// With no stored hash, still do the work of a comparison, so the response time
// does not tell whether the account exists.
export const verifyPassword = async (password, passwordHash) => {
  dummyHash ??= hashPassword(randomBytes(16).toString('hex'));
  const matches = await bcrypt.compare(password, passwordHash ?? (await dummyHash));
  return Boolean(passwordHash) && matches;
};
