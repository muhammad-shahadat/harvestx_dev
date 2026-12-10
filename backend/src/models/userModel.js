export const findUserByEmail = async (client, email) => {
  const { rows } = await client.query(
    `SELECT id, email, password_hash, google_sub, account_status, preferred_language
       FROM users
      WHERE email = $1`,
    [email],
  );
  return rows[0] ?? null;
};

// Auth changes lock the user row first, so they run one at a time per account.
// NO KEY UPDATE leaves inserts that only reference the user unblocked.
export const lockUserById = async (client, userId) => {
  const { rows } = await client.query(
    `SELECT id, email, password_hash, google_sub, email_verified_at, role, account_status,
            full_name, preferred_language
       FROM users
      WHERE id = $1
        FOR NO KEY UPDATE`,
    [userId],
  );
  return rows[0] ?? null;
};

export const findUserByGoogleSub = async (client, googleSub) => {
  const { rows } = await client.query('SELECT id FROM users WHERE google_sub = $1', [googleSub]);
  return rows[0] ?? null;
};

// Google has already verified the address, so the account starts active (FR-1a). The role is
// the schema default, general_user (FR-2c). Returns null when the address or the Google account
// is taken, including by a request running at the same time.
export const insertGoogleUser = async (
  client,
  { email, googleSub, fullName, preferredLanguage },
) => {
  const { rows } = await client.query(
    `INSERT INTO users (email, google_sub, email_verified_at, account_status, full_name,
                        preferred_language)
     VALUES ($1, $2, now(), 'active', $3, $4)
     ON CONFLICT DO NOTHING
     RETURNING id, email, role, account_status, full_name, preferred_language`,
    [email, googleSub, fullName, preferredLanguage],
  );
  return rows[0] ?? null;
};

// FR-1g: a password and mobile number set on an address nobody verified may belong to a
// stranger, so both are cleared. One statement, so the users_has_credential check always holds.
// The right-hand sides read the values from before the update.
export const linkGoogleAccount = async (client, userId, googleSub) => {
  const { rows } = await client.query(
    `UPDATE users
        SET google_sub = $2,
            password_hash = CASE WHEN email_verified_at IS NULL THEN NULL ELSE password_hash END,
            mobile_number = CASE WHEN email_verified_at IS NULL THEN NULL ELSE mobile_number END,
            email_verified_at = coalesce(email_verified_at, now()),
            account_status = CASE
              WHEN account_status = 'pending_email_verification' THEN 'active'::account_status
              ELSE account_status
            END
      WHERE id = $1 AND google_sub IS NULL
      RETURNING id, email, role, account_status, full_name, preferred_language`,
    [userId, googleSub],
  );
  return rows[0] ?? null;
};

export const findAuthUserById = async (client, userId) => {
  const { rows } = await client.query(
    'SELECT id, role, account_status FROM users WHERE id = $1',
    [userId],
  );
  return rows[0] ?? null;
};

// Returns null when the address is already taken, including by a request running at the same time.
export const insertUser = async (
  client,
  { email, passwordHash, fullName, mobileNumber, preferredLanguage },
) => {
  const { rows } = await client.query(
    `INSERT INTO users (email, password_hash, full_name, mobile_number, preferred_language)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (email) DO NOTHING
     RETURNING id, email, preferred_language`,
    [email, passwordHash, fullName, mobileNumber, preferredLanguage],
  );
  return rows[0] ?? null;
};

// Only a pending account changes status: verifying an email must not lift a ban.
export const markEmailVerified = async (client, userId) => {
  await client.query(
    `UPDATE users
        SET email_verified_at = coalesce(email_verified_at, now()),
            account_status = CASE
              WHEN account_status = 'pending_email_verification' THEN 'active'::account_status
              ELSE account_status
            END
      WHERE id = $1`,
    [userId],
  );
};

export const updatePasswordHash = async (client, userId, passwordHash) => {
  await client.query('UPDATE users SET password_hash = $2 WHERE id = $1', [userId, passwordHash]);
};

export const updateLastLogin = async (client, userId) => {
  await client.query('UPDATE users SET last_login_at = now() WHERE id = $1', [userId]);
};

// For the account's own holder only: it includes mobile_number, which no other user may see
// (FR-1f).
export const findOwnUser = async (client, userId) => {
  const { rows } = await client.query(
    `SELECT id, email, full_name, mobile_number, preferred_language, role, account_status,
            email_verified_at, created_at
       FROM users
      WHERE id = $1`,
    [userId],
  );
  return rows[0] ?? null;
};

// Column names come from this list, never from the request.
const PROFILE_COLUMNS = ['full_name', 'mobile_number', 'preferred_language'];

export const updateOwnUser = async (client, userId, changes) => {
  const columns = PROFILE_COLUMNS.filter((column) => changes[column] !== undefined);
  const assignments = columns.map((column, index) => `${column} = $${index + 2}`);
  await client.query(`UPDATE users SET ${assignments.join(', ')} WHERE id = $1`, [
    userId,
    ...columns.map((column) => changes[column]),
  ]);
};
