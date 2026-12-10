// Import before anything that loads src/config/env.js. dotenv does not override variables that
// are already set, so tests never see the real mail or token settings in .env.
// NODE_ENV=test makes env.js use TEST_DATABASE_URL, the one value still taken from .env.
import { randomBytes } from 'node:crypto';

Object.assign(process.env, {
  NODE_ENV: 'test',
  CORS_ORIGINS: 'http://app.test',
  TRUST_PROXY: '0',
  JWT_ACCESS_SECRET: randomBytes(48).toString('base64url'),
  JWT_ISSUER: 'harvestx-api',
  JWT_AUDIENCE: 'harvestx-web',
  COOKIE_SAMESITE: 'strict',
  GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.invalid',
  APP_URL: 'http://app.test',
  // .invalid never resolves, so a test that forgot the stub still could not send mail.
  SMTP_HOST: 'smtp.invalid',
  SMTP_PORT: '587',
  SMTP_USER: 'test',
  SMTP_PASSWORD: 'test',
  MAIL_FROM: 'HarvestX <no-reply@example.test>',
  // Not a real account, so a test that forgot the stub still could not upload.
  CLOUDINARY_URL: 'cloudinary://000000000000000:test-secret@test-cloud',
  CLOUDINARY_FOLDER_NAME: 'test_harvestx',
  FIELD_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  // In memory only: no payment provider is ever called (API_PLAN decision 3).
  PAYMENT_GATEWAY: 'fake',
});
