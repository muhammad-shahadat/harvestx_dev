// Importing env.js validates the real environment, so set the test one first.
import './helpers/setupEnv.js';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from '../src/config/env.js';

const valid = {
  DATABASE_URL: 'postgresql://user:pass@db.invalid/name',
  JWT_ACCESS_SECRET: 's'.repeat(32),
  APP_URL: 'https://app.invalid/',
  GOOGLE_CLIENT_ID: 'client.apps.googleusercontent.invalid',
  SMTP_HOST: 'smtp.invalid',
  SMTP_USER: 'user',
  SMTP_PASSWORD: 'secret',
  MAIL_FROM: 'no-reply@app.invalid',
};

describe('parseEnv', () => {
  it('accepts the minimum and applies the non-secret defaults', () => {
    const env = parseEnv(valid);

    assert.equal(env.nodeEnv, 'development');
    assert.equal(env.port, 3000);
    assert.deepEqual(env.corsOrigins, []);
  });

  it('applies the auth and mail defaults', () => {
    const env = parseEnv(valid);

    assert.equal(env.smtp.port, 587);
    assert.equal(env.cookieSameSite, 'strict');
    assert.equal(env.trustProxy, 0);
    assert.equal(env.appUrl, 'https://app.invalid');
  });

  it('requires the secrets, mail settings and app URL', () => {
    for (const name of Object.keys(valid)) {
      assert.throws(() => parseEnv({ ...valid, [name]: '' }), new RegExp(name), name);
    }
  });

  it('rejects a short secret and bad auth or mail values', () => {
    assert.throws(() => parseEnv({ ...valid, JWT_ACCESS_SECRET: 'short' }), /JWT_ACCESS_SECRET/);
    assert.throws(() => parseEnv({ ...valid, SMTP_PORT: 'abc' }), /SMTP_PORT/);
    assert.throws(() => parseEnv({ ...valid, APP_URL: 'ftp://app.invalid' }), /APP_URL/);
    assert.throws(() => parseEnv({ ...valid, COOKIE_SAMESITE: 'no' }), /COOKIE_SAMESITE/);
    assert.throws(() => parseEnv({ ...valid, TRUST_PROXY: 'true' }), /TRUST_PROXY/);
  });

  it('requires DATABASE_URL', () => {
    assert.throws(() => parseEnv({}), /DATABASE_URL is required/);
  });

  it('does not echo a bad value', () => {
    assert.throws(
      () => parseEnv({ DATABASE_URL: 'mysql://user:topsecret@host/db' }),
      (error) => !error.message.includes('topsecret'),
    );
  });

  it('rejects a bad port, environment name or origin', () => {
    assert.throws(() => parseEnv({ ...valid, PORT: '70000' }), /PORT/);
    assert.throws(() => parseEnv({ ...valid, NODE_ENV: 'staging' }), /NODE_ENV/);
    assert.throws(() => parseEnv({ ...valid, CORS_ORIGINS: '*' }), /CORS_ORIGINS/);
    assert.throws(() => parseEnv({ ...valid, CORS_ORIGINS: 'https://a.test/path' }), /CORS_ORIGINS/);
  });
});
