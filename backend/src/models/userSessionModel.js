export const insertSession = async (client, { userId, tokenHash, userAgent, ip, ttlSeconds }) => {
  await client.query(
    `INSERT INTO user_sessions (user_id, refresh_token_hash, user_agent, ip, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))`,
    [userId, tokenHash, userAgent, ip, ttlSeconds],
  );
};

export const findSessionUserId = async (client, tokenHash) => {
  const { rows } = await client.query(
    'SELECT user_id FROM user_sessions WHERE refresh_token_hash = $1',
    [tokenHash],
  );
  return rows[0]?.user_id ?? null;
};

export const revokeActiveSession = async (client, userId, tokenHash) => {
  const { rowCount } = await client.query(
    `UPDATE user_sessions
        SET revoked_at = now()
      WHERE refresh_token_hash = $1 AND user_id = $2
        AND revoked_at IS NULL AND expires_at > now()`,
    [tokenHash, userId],
  );
  return rowCount === 1;
};

// True when this token was replaced by a refresh longer ago than the grace period, so someone
// is using an old copy. Rotation writes the old revoked_at and the new created_at in one
// transaction, so they are equal. Logout and password reset create no such row, and a stale
// cookie left over from them must not end the user's newer sessions.
export const isRotatedTokenReplay = async (client, userId, tokenHash, graceSeconds) => {
  const { rows } = await client.query(
    `SELECT 1
       FROM user_sessions old
      WHERE old.refresh_token_hash = $1 AND old.user_id = $2
        AND old.revoked_at < clock_timestamp() - make_interval(secs => $3)
        AND EXISTS (
          SELECT 1
            FROM user_sessions replacement
           WHERE replacement.user_id = old.user_id
             AND replacement.created_at = old.revoked_at
             AND replacement.id <> old.id
        )`,
    [tokenHash, userId, graceSeconds],
  );
  return rows.length > 0;
};

export const revokeAllSessions = async (client, userId) => {
  await client.query(
    'UPDATE user_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
    [userId],
  );
};
