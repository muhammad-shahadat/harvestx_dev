import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';

// For the *_enc columns (FR-40a). Stored as: version | iv | tag | ciphertext. The version byte
// leaves room to change the key or the format without guessing what an old row holds.
const VERSION = 1;
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = 1 + IV_BYTES + TAG_BYTES;

export const encryptField = (plainText) => {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, env.fieldEncryptionKey, iv);
  const cipherText = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), cipherText]);
};

export const decryptField = (stored) => {
  if (stored[0] !== VERSION) {
    throw new Error('Unknown encrypted field version');
  }
  const decipher = createDecipheriv(
    ALGORITHM,
    env.fieldEncryptionKey,
    stored.subarray(1, 1 + IV_BYTES),
    { authTagLength: TAG_BYTES },
  );
  decipher.setAuthTag(stored.subarray(1 + IV_BYTES, HEADER_BYTES));
  return Buffer.concat([
    decipher.update(stored.subarray(HEADER_BYTES)),
    decipher.final(),
  ]).toString('utf8');
};
