// Importing env.js validates the real environment, so set the test one first.
import './helpers/setupEnv.js';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv, startupWarnings } from '../src/config/env.js';

const valid = {
  DATABASE_URL: 'postgresql://user:pass@db.invalid/name',
  JWT_ACCESS_SECRET: 's'.repeat(32),
  APP_URL: 'https://app.invalid/',
  GOOGLE_CLIENT_ID: 'client.apps.googleusercontent.invalid',
  SMTP_HOST: 'smtp.invalid',
  SMTP_USER: 'user',
  SMTP_PASSWORD: 'secret',
  MAIL_FROM: 'no-reply@app.invalid',
  CLOUDINARY_URL: 'cloudinary://key:secret@cloud',
  CLOUDINARY_FOLDER_NAME: 'harvestx',
  FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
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

  it('FR-40a, FR-40d parses the Cloudinary settings and the encryption key', () => {
    const env = parseEnv(valid);

    assert.deepEqual(env.cloudinary, {
      cloudName: 'cloud',
      apiKey: 'key',
      apiSecret: 'secret',
      folder: 'harvestx',
    });
    assert.equal(env.fieldEncryptionKey.length, 32);
  });

  it('rejects bad Cloudinary settings and encryption keys without echoing them', () => {
    const bad = {
      CLOUDINARY_URL: ['https://key:topsecret@cloud', 'cloudinary://onlycloud'],
      CLOUDINARY_FOLDER_NAME: ['/leading', 'a//b', '../up'],
      FIELD_ENCRYPTION_KEY: [
        Buffer.alloc(16).toString('base64'),
        `${valid.FIELD_ENCRYPTION_KEY}!`,
      ],
    };
    for (const [name, values] of Object.entries(bad)) {
      for (const value of values) {
        assert.throws(
          () => parseEnv({ ...valid, [name]: value }),
          (error) => error.message.includes(name) && !error.message.includes(value),
          name,
        );
      }
    }
  });

  it('requires DATABASE_URL', () => {
    assert.throws(() => parseEnv({}), /DATABASE_URL is required/);
  });

  it('uses only TEST_DATABASE_URL under test', () => {
    const testUrl = 'postgresql://user:pass@localhost:5432/harvestx_test';
    const source = { ...valid, NODE_ENV: 'test', TEST_DATABASE_URL: testUrl };

    assert.equal(parseEnv(source).databaseUrl, testUrl);
    assert.equal(parseEnv({ ...source, DATABASE_URL: '' }).databaseUrl, testUrl);
    assert.equal(parseEnv({ ...valid, TEST_DATABASE_URL: testUrl }).databaseUrl, valid.DATABASE_URL);
  });

  it('refuses a missing TEST_DATABASE_URL, or one naming the DATABASE_URL database', () => {
    const source = { ...valid, NODE_ENV: 'test' };

    assert.throws(() => parseEnv(source), /TEST_DATABASE_URL is required/);
    for (const url of [valid.DATABASE_URL, 'postgres://other:topsecret@DB.invalid:5432/name?a=b']) {
      assert.throws(
        () => parseEnv({ ...source, TEST_DATABASE_URL: url }),
        (error) =>
          error.message.includes('TEST_DATABASE_URL must not') && !error.message.includes(url),
      );
    }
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

  it('decision 3: the payment gateway is off unless the fake is asked for', () => {
    assert.equal(parseEnv(valid).paymentGateway, 'off');
    assert.equal(parseEnv(valid).allowFakePayments, false);
    assert.equal(parseEnv({ ...valid, PAYMENT_GATEWAY: 'off' }).paymentGateway, 'off');
    assert.equal(parseEnv({ ...valid, PAYMENT_GATEWAY: 'fake' }).paymentGateway, 'fake');
    assert.throws(() => parseEnv({ ...valid, PAYMENT_GATEWAY: 'sslcommerz' }), /PAYMENT_GATEWAY/);
    assert.equal(parseEnv({ ...valid, NODE_ENV: 'production' }).paymentGateway, 'off');
  });

  it('decision 3: the fake runs in production only with ALLOW_FAKE_PAYMENTS=true', () => {
    const production = { ...valid, NODE_ENV: 'production', PAYMENT_GATEWAY: 'fake' };
    for (const allow of [undefined, '', 'false']) {
      assert.throws(
        () => parseEnv({ ...production, ALLOW_FAKE_PAYMENTS: allow }),
        /PAYMENT_GATEWAY=fake is not allowed when NODE_ENV=production unless ALLOW_FAKE_PAYMENTS=true/,
      );
    }
    const allowed = parseEnv({ ...production, ALLOW_FAKE_PAYMENTS: 'true' });
    assert.equal(allowed.paymentGateway, 'fake');
    assert.equal(allowed.allowFakePayments, true);

    // A spelling that is not true or false is refused rather than read as false.
    for (const allow of ['yes', '1', 'TRUE']) {
      assert.throws(
        () => parseEnv({ ...valid, ALLOW_FAKE_PAYMENTS: allow }),
        /ALLOW_FAKE_PAYMENTS must be true or false/,
      );
    }
    // The switch alone changes nothing.
    const switchOnly = parseEnv({ ...valid, NODE_ENV: 'production', ALLOW_FAKE_PAYMENTS: 'true' });
    assert.equal(switchOnly.paymentGateway, 'off');
  });

  it('decision 3: one startup warning, only for the fake in production', () => {
    const production = { ...valid, NODE_ENV: 'production' };
    const warnings = startupWarnings(
      parseEnv({ ...production, PAYMENT_GATEWAY: 'fake', ALLOW_FAKE_PAYMENTS: 'true' }),
    );
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /PAYMENT_GATEWAY=fake in production/);
    assert.deepEqual(startupWarnings(parseEnv(production)), []);
    assert.deepEqual(startupWarnings(parseEnv({ ...valid, PAYMENT_GATEWAY: 'fake' })), []);
    assert.deepEqual(
      startupWarnings(parseEnv({ ...production, ALLOW_FAKE_PAYMENTS: 'true' })),
      [],
    );
  });
});
