// Queries on other users' accounts. Only staff routes and the first-admin script may use them.
// password_hash is never selected.

const escapeLike = (text) => text.replace(/[\\%_]/g, '\\$&');

const USER_FILTER = `($1::user_role IS NULL OR u.role = $1)
        AND ($2::account_status IS NULL OR u.account_status = $2)
        AND ($3::text IS NULL OR u.email::text ILIKE $3 OR u.full_name ILIKE $3)`;

const userFilterValues = ({ role, status, search }) => [
  role,
  status,
  search === null ? null : `%${escapeLike(search)}%`,
];

export const countUsers = async (client, filter) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM users u WHERE ${USER_FILTER}`,
    userFilterValues(filter),
  );
  return rows[0].total;
};

// The mobile number is on the detail only: a list does not need it.
export const findUsers = async (client, filter, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT u.id, u.email, u.full_name, u.role, u.account_status, u.last_login_at, u.created_at,
            f.user_id IS NOT NULL AS has_farmer_profile,
            b.user_id IS NOT NULL AS has_buyer_profile,
            b.business_name
       FROM users u
       LEFT JOIN farmer_profiles f ON f.user_id = u.id
       LEFT JOIN buyer_profiles b ON b.user_id = u.id
      WHERE ${USER_FILTER}
      ORDER BY u.created_at DESC, u.id DESC
      LIMIT $4 OFFSET $5`,
    [...userFilterValues(filter), limit, offset],
  );
  return rows;
};

// Includes mobile_number, which administrators may see (FR-1f).
export const findUserDetail = async (client, userId) => {
  const { rows } = await client.query(
    `SELECT id, email, full_name, mobile_number, preferred_language, role, account_status,
            email_verified_at, last_login_at, created_at
       FROM users
      WHERE id = $1`,
    [userId],
  );
  return rows[0] ?? null;
};

export const countStaff = async (client) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total
       FROM users
      WHERE role IN ('admin', 'logistics_operator')`,
  );
  return rows[0].total;
};

const STAFF_SELECT = `SELECT u.id, u.email, u.full_name, u.mobile_number, u.role,
            u.account_status, u.last_login_at, u.created_at,
            ARRAY(SELECT p.permission::text
                    FROM staff_permissions p
                   WHERE p.user_id = u.id
                   ORDER BY 1) AS permissions
       FROM users u`;

export const findStaff = async (client, { limit, offset }) => {
  const { rows } = await client.query(
    `${STAFF_SELECT}
      WHERE u.role IN ('admin', 'logistics_operator')
      ORDER BY u.created_at DESC, u.id DESC
      LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  return rows;
};

export const findStaffById = async (client, userId) => {
  const { rows } = await client.query(
    `${STAFF_SELECT}
      WHERE u.id = $1 AND u.role IN ('admin', 'logistics_operator')`,
    [userId],
  );
  return rows[0] ?? null;
};

// Locked in id order, so two requests that touch the same pair cannot deadlock.
export const lockUsersByIds = async (client, userIds) => {
  const { rows } = await client.query(
    `SELECT id, email, role, account_status, email_verified_at
       FROM users
      WHERE id = ANY($1::uuid[])
      ORDER BY id
        FOR NO KEY UPDATE`,
    [userIds],
  );
  return rows;
};

export const updateAccountStatus = async (client, userId, status) => {
  await client.query('UPDATE users SET account_status = $2 WHERE id = $1', [userId, status]);
};

// Returns null when the address is already taken.
export const insertStaffUser = async (
  client,
  { email, passwordHash, role, fullName, mobileNumber, preferredLanguage },
) => {
  const { rows } = await client.query(
    `INSERT INTO users (email, password_hash, role, full_name, mobile_number, preferred_language)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (email) DO NOTHING
     RETURNING id`,
    [email, passwordHash, role, fullName, mobileNumber, preferredLanguage],
  );
  return rows[0] ?? null;
};

export const lockFirstAdminCreation = async (client) => {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('harvestx.first_admin'))");
};

// An invited administrator who has not set a password yet still counts.
export const hasUsableAdmin = async (client) => {
  const { rows } = await client.query(
    `SELECT EXISTS (
       SELECT 1
         FROM users
        WHERE role = 'admin' AND account_status NOT IN ('banned', 'deactivated')
     ) AS found`,
  );
  return rows[0].found;
};

export const insertFirstAdminUser = async (client, { email, passwordHash, fullName }) => {
  const { rows } = await client.query(
    `INSERT INTO users (email, password_hash, role, account_status, full_name, email_verified_at)
     VALUES ($1, $2, 'admin', 'active', $3, now())
     ON CONFLICT (email) DO NOTHING
     RETURNING id, email`,
    [email, passwordHash, fullName],
  );
  return rows[0] ?? null;
};

// Only approval and withdrawal change the role of a self-registered user (FR-2c, FR-3h).
export const updateUserRole = async (client, userId, role) => {
  await client.query(`UPDATE users SET role = $2 WHERE id = $1`, [userId, role]);
};
