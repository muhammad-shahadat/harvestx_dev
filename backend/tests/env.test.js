import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from '../src/config/env.js';

const valid = { DATABASE_URL: 'postgresql://user:pass@db.invalid/name' };

describe('parseEnv', () => {
  it('accepts the minimum and applies the non-secret defaults', () => {
    const env = parseEnv(valid);

    assert.equal(env.nodeEnv, 'development');
    assert.equal(env.port, 3000);
    assert.deepEqual(env.corsOrigins, []);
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
