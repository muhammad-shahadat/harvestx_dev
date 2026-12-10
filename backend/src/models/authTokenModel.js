export const insertAuthToken = async (client, { userId, purpose, tokenHash, ttlSeconds }) => {
  await client.query(
    `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(secs => $4))`,
    [userId, purpose, tokenHash, ttlSeconds],
  );
};

export const findAuthTokenUserId = async (client, tokenHash, purpose) => {
  const { rows } = await client.query(
    'SELECT user_id FROM auth_tokens WHERE token_hash = $1 AND purpose = $2',
    [tokenHash, purpose],
  );
  return rows[0]?.user_id ?? null;
};

// Conditional update: of two requests with the same token, only one gets true.
export const consumeAuthToken = async (client, { userId, tokenHash, purpose }) => {
  const { rowCount } = await client.query(
    `UPDATE auth_tokens
        SET used_at = now()
      WHERE token_hash = $1 AND purpose = $2 AND user_id = $3
        AND used_at IS NULL AND expires_at > now()`,
    [tokenHash, purpose, userId],
  );
  return rowCount === 1;
};

export const invalidateAuthTokens = async (client, userId, purpose) => {
  await client.query(
    `UPDATE auth_tokens
        SET used_at = now()
      WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL`,
    [userId, purpose],
  );
};

// A job query: there is no user, rows are chosen by their expiry only.
export const deleteExpiredAuthTokens = async (client, batchSize) => {
  const { rowCount } = await client.query(
    `DELETE FROM auth_tokens
      WHERE id IN (
        SELECT id
          FROM auth_tokens
         WHERE expires_at < now()
         ORDER BY expires_at, id
         LIMIT $1
           FOR UPDATE SKIP LOCKED
      )`,
    [batchSize],
  );
  return rowCount;
};
