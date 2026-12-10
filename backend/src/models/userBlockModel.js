// FR-15c, FR-15d. Blocks affect chat only. user_blocks is one of the few tables where a row is
// deleted: unblocking removes it.

// Either direction stops the chat (SCHEMA_PLAN §4).
export const isBlockedBetween = async (client, userId, otherId) => {
  const { rows } = await client.query(
    `SELECT EXISTS (
       SELECT 1
         FROM user_blocks
        WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)
     ) AS blocked`,
    [userId, otherId],
  );
  return rows[0].blocked;
};

export const userExists = async (client, userId) => {
  const { rows } = await client.query('SELECT EXISTS (SELECT 1 FROM users WHERE id = $1) AS found', [
    userId,
  ]);
  return rows[0].found;
};

export const countBlocks = async (client, blockerId) => {
  const { rows } = await client.query(
    'SELECT count(*)::int AS total FROM user_blocks WHERE blocker_id = $1',
    [blockerId],
  );
  return rows[0].total;
};

export const findBlocks = async (client, blockerId, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT b.blocked_id AS user_id, p.full_name, p.role, p.business_name, b.created_at
       FROM user_blocks b
       JOIN user_public_profiles p ON p.id = b.blocked_id
      WHERE b.blocker_id = $1
      ORDER BY b.created_at DESC, b.blocked_id
      LIMIT $2 OFFSET $3`,
    [blockerId, limit, offset],
  );
  return rows;
};

// Blocking twice keeps the first time (the PUT is idempotent).
export const insertBlock = async (client, blockerId, blockedId) => {
  const { rows } = await client.query(
    `INSERT INTO user_blocks (blocker_id, blocked_id)
     VALUES ($1, $2)
     ON CONFLICT (blocker_id, blocked_id) DO UPDATE SET blocker_id = excluded.blocker_id
     RETURNING blocked_id AS user_id, created_at`,
    [blockerId, blockedId],
  );
  return rows[0];
};

export const deleteBlock = async (client, blockerId, blockedId) => {
  const { rowCount } = await client.query(
    'DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2',
    [blockerId, blockedId],
  );
  return rowCount > 0;
};
