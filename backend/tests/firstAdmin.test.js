import { closePool } from './helpers/index.js';
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { login, query } from './helpers/auth.js';
import { auditFor, createAdmin, retireTestAccounts, staffEmail } from './helpers/staff.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { createFirstAdmin } from '../src/services/firstAdminService.js';
import { askHidden } from '../src/utils/prompt.js';

// These tests call the function; the script is never run.
const input = (overrides = {}) => ({
  email: staffEmail('first'),
  fullName: 'test_first admin',
  password: randomBytes(12).toString('base64url'),
  ...overrides,
});

// Stands in for a database with no administrator, which this one may not be.
const noAdminYet = { hasAdmin: async () => false };

const countByEmail = async (email) => {
  const [row] = await query('SELECT count(*)::int AS total FROM users WHERE email = $1', [email]);
  return row.total;
};

before(retireTestAccounts);
beforeEach(resetRateLimits);

after(async () => {
  try {
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-2d first administrator (decision 16)', () => {
  it('creates a verified admin with every permission and a system audit entry', async () => {
    const data = input();
    const admin = await createFirstAdmin(data, noAdminYet);

    const [row] = await query(
      `SELECT role, account_status, password_hash, email_verified_at,
              (SELECT count(*)::int FROM staff_permissions p WHERE p.user_id = u.id) AS held,
              cardinality(enum_range(NULL::staff_permission)) AS known
         FROM users u
        WHERE id = $1`,
      [admin.id],
    );
    assert.equal(row.role, 'admin');
    assert.equal(row.account_status, 'active');
    assert.ok(row.email_verified_at);
    assert.ok(!row.password_hash.includes(data.password));
    assert.equal(row.held, row.known);

    const [entry] = await auditFor(admin.id);
    assert.equal(entry.action, 'staff.create_first_admin');
    assert.equal(entry.actor_type, 'system');
    assert.ok(!JSON.stringify(entry).includes(data.password));

    const { res } = await login(data.email, data.password);
    assert.equal(res.status, 200);
  });

  it('refuses when an administrator already exists', async () => {
    await createAdmin(['user_management']);
    const data = input();
    await assert.rejects(createFirstAdmin(data), { code: 'ADMIN_EXISTS' });
    assert.equal(await countByEmail(data.email), 0);
  });

  it('does not turn an existing account into an admin', async () => {
    const data = input();
    await createFirstAdmin(data, noAdminYet);
    await assert.rejects(createFirstAdmin(data, noAdminYet), { code: 'EMAIL_TAKEN' });
  });

  it('validates its input without repeating the password', async () => {
    for (const bad of [
      { email: 'not-an-email' },
      { fullName: '  ' },
      { password: 'short' },
      { password: 'x'.repeat(73) },
    ]) {
      const error = await createFirstAdmin(input(bad), noAdminYet).then(
        () => assert.fail('accepted'),
        (caught) => caught,
      );
      assert.equal(error.code, 'VALIDATION_FAILED', JSON.stringify(Object.keys(bad)));
      if (bad.password) {
        assert.ok(!JSON.stringify(error.errors).includes(bad.password));
      }
    }
  });
});

describe('hidden password input', () => {
  const streams = () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const written = [];
    stdout.on('data', (chunk) => written.push(chunk.toString()));
    return { stdin, stdout, shown: () => written.join('') };
  };

  it('returns what was typed and shows only the label', async () => {
    const { stdin, stdout, shown } = streams();
    const answer = askHidden('Password: ', { input: stdin, output: stdout });
    stdin.write('s3cret-value\r');
    assert.equal(await answer, 's3cret-value');
    assert.equal(shown(), 'Password: \n');
  });

  it('rejects on Ctrl+C', async () => {
    const { stdin, stdout, shown } = streams();
    const answer = askHidden('Password: ', { input: stdin, output: stdout });
    stdin.write('half\u0003');
    await assert.rejects(answer, { message: 'Cancelled' });
    assert.ok(!shown().includes('half'));
  });
});
