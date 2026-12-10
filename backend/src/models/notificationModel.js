// The client builds the text from `type` and `params`, in either language (FR-39a). Call inside
// the transaction that makes the change; services use notifyUser, which also delivers it live.
export const insertNotification = async (
  client,
  { userId, type, params = {}, entityType = null, entityId = null },
) => {
  const { rows } = await client.query(
    `INSERT INTO notifications (user_id, type, params, entity_type, entity_id)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, user_id, type, params, entity_type, entity_id, read_at, created_at`,
    [userId, type, JSON.stringify(params), entityType, entityId],
  );
  return rows[0];
};

// FR-37b. Opening a chat also reads the notices that pointed at it.
export const markEntityNotificationsRead = async (client, userId, { type, entityType, entityId }) => {
  const { rowCount } = await client.query(
    `UPDATE notifications
        SET read_at = now()
      WHERE user_id = $1 AND type = $2 AND entity_type = $3 AND entity_id = $4 AND read_at IS NULL`,
    [userId, type, entityType, entityId],
  );
  return rowCount;
};

export const findNotifications = async (client, userId, { cursor, limit }) => {
  const { rows } = await client.query(
    `SELECT id, type, params, entity_type, entity_id, read_at, created_at
       FROM notifications
      WHERE user_id = $1 AND ($2::bigint IS NULL OR id < $2)
      ORDER BY id DESC
      LIMIT $3`,
    [userId, cursor, limit],
  );
  return rows;
};

export const countUnreadNotifications = async (client, userId) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total
       FROM notifications
      WHERE user_id = $1 AND read_at IS NULL`,
    [userId],
  );
  return rows[0].total;
};

// Reading twice keeps the first time.
export const markNotificationRead = async (client, userId, id) => {
  const { rows } = await client.query(
    `UPDATE notifications
        SET read_at = coalesce(read_at, now())
      WHERE id = $1 AND user_id = $2
      RETURNING id, type, params, entity_type, entity_id, read_at, created_at`,
    [id, userId],
  );
  return rows[0] ?? null;
};

export const markAllNotificationsRead = async (client, userId) => {
  const { rowCount } = await client.query(
    'UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL',
    [userId],
  );
  return rowCount;
};
