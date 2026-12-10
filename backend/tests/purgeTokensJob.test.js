import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { closePool, createCleanup, testName } from './helpers/index.js';
import { createUser, query } from './helpers/auth.js';
import { runPurgeTokensJob } from '../src/jobs/purgeTokensJob.js';

const cleanup = createCleanup();

after(async () => {
  try {
    await cleanup.run();
  } finally {
    await closePool();
  }
});

const insertToken = (userId, hash, offset) =>
  query(
    `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at)
     VALUES ($1, 'email_verify', $2, now() + $3::interval)`,
    [userId, hash, offset],
  );

describe('job: purge tokens', () => {
  it('deletes expired tokens, keeps live ones, and is safe to run twice at once', async () => {
    const user = await createUser(cleanup);
    const live = testName('live');
    await insertToken(user.id, testName('expired'), '-1 hour');
    await insertToken(user.id, live, '1 hour');

    await Promise.all([runPurgeTokensJob(), runPurgeTokensJob()]);
    await runPurgeTokensJob();

    const rows = await query('SELECT token_hash FROM auth_tokens WHERE user_id = $1', [user.id]);
    assert.deepEqual(rows, [{ token_hash: live }]);
  });
});
