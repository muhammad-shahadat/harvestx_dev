// Append-only history of suspensions, bans and reinstatements (FR-36e).
export const insertAccountRestriction = async (client, { userId, action, reason, actorId }) => {
  await client.query(
    `INSERT INTO account_restrictions (user_id, action, reason, actor_id)
     VALUES ($1, $2, $3, $4)`,
    [userId, action, reason, actorId],
  );
};

// For staff with user_management only.
export const findAccountRestrictions = async (client, userId) => {
  const { rows } = await client.query(
    `SELECT id, action, reason, actor_id, created_at
       FROM account_restrictions
      WHERE user_id = $1
      ORDER BY created_at DESC, id DESC`,
    [userId],
  );
  return rows;
};
