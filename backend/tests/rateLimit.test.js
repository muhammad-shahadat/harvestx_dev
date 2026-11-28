import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { closePool } from './helpers/index.js';
import { post } from './helpers/auth.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';

beforeEach(() => resetRateLimits());
after(() => closePool());

// Invalid bodies are enough: the limiter runs before validation and counts every request.
const LIMITS = [
  ['/register', 10],
  ['/verify-email', 20],
  ['/verify-email/resend', 5],
  ['/login', 10],
  ['/google', 10],
  ['/forgot-password', 5],
  ['/reset-password', 10],
];

describe('FR-40c rate limits on auth routes', () => {
  for (const [path, limit] of LIMITS) {
    it(`refuses request ${limit + 1} to ${path}`, async () => {
      for (let attempt = 0; attempt < limit; attempt += 1) {
        assert.equal((await post(path, {})).status, 422);
      }

      const res = await post(path, {});

      assert.equal(res.status, 429);
      assert.equal(res.body.code, 'RATE_LIMITED');
    });
  }

  it('limits refresh', async () => {
    for (let attempt = 0; attempt < 60; attempt += 1) {
      assert.equal((await post('/refresh')).status, 401);
    }

    assert.equal((await post('/refresh')).status, 429);
  });
});
