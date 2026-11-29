import { randomUUID } from 'node:crypto';
import { TEST_PREFIX } from './index.js';
import { query } from './auth.js';
import { signAccessToken } from '../../src/utils/tokens.js';

// account_restrictions and audit_entries are append-only, so a user they reference can never be
// deleted. Every user made here has this prefix and is retired after the tests, so no usable
// test account (above all, no administrator) is left on the shared database.
const STAFF_PREFIX = `${TEST_PREFIX}staff_`;
const PATTERN = `${STAFF_PREFIX.replaceAll('_', '\\_')}%@example.test`;
const NO_LOGIN = '!no-login';

export const REASON = `${TEST_PREFIX}reason`;

export const staffEmail = (label = 'user') =>
  `${STAFF_PREFIX}${label}_${randomUUID().slice(0, 8)}@example.test`;

// Pass `cleanup` only for a user that no append-only row will reference: it is then deleted.
export const createAccount = async ({
  cleanup,
  role = 'general_user',
  status = 'active',
  permissions = [],
  passwordHash = NO_LOGIN,
  verified = true,
  mobileNumber = null,
} = {}) => {
  const email = staffEmail();
  cleanup?.track('users', 'email', email);
  const [user] = await query(
    `INSERT INTO users (email, password_hash, role, account_status, full_name, mobile_number,
                        email_verified_at)
     VALUES ($1, $2, $3, $4, 'test_user', $5, CASE WHEN $6::boolean THEN now() END)
     RETURNING id, email`,
    [email, passwordHash, role, status, mobileNumber, verified],
  );
  if (permissions.length > 0) {
    await query(
      'INSERT INTO staff_permissions (user_id, permission) SELECT $1, unnest($2::staff_permission[])',
      [user.id, permissions],
    );
  }
  return { ...user, token: signAccessToken(user.id) };
};

export const createAdmin = (permissions, options) =>
  createAccount({ role: 'admin', permissions, ...options });

// Also picks up leftovers from an interrupted run.
export const retireTestAccounts = async () => {
  const mine = 'SELECT id FROM users WHERE email::text LIKE $1';
  await query(`DELETE FROM staff_permissions WHERE user_id IN (${mine})`, [PATTERN]);
  await query(`DELETE FROM notifications WHERE user_id IN (${mine})`, [PATTERN]);
  await query(`DELETE FROM auth_tokens WHERE user_id IN (${mine})`, [PATTERN]);
  await query(
    `UPDATE user_sessions SET revoked_at = now()
      WHERE revoked_at IS NULL AND user_id IN (${mine})`,
    [PATTERN],
  );
  await query(
    `UPDATE users
        SET account_status = 'deactivated', password_hash = $2, google_sub = NULL
      WHERE email::text LIKE $1`,
    [PATTERN, NO_LOGIN],
  );
};

export const auditFor = (entityId) =>
  query(
    `SELECT actor_id, actor_type, action, reason, old_values, new_values
       FROM audit_entries
      WHERE entity_type = 'user' AND entity_id = $1
      ORDER BY id`,
    [entityId],
  );
