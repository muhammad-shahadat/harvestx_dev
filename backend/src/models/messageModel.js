// FR-13d, FR-13e, FR-14d. `body` only ever holds masked text.

const MESSAGE_COLUMNS = 'm.id, m.conversation_id, m.sender_id, m.body, m.was_masked, m.created_at';

export const insertMessage = async (client, { conversationId, senderId, body, wasMasked }) => {
  const { rows } = await client.query(
    `INSERT INTO messages AS m (conversation_id, sender_id, body, was_masked)
     VALUES ($1, $2, $3, $4)
     RETURNING ${MESSAGE_COLUMNS}`,
    [conversationId, senderId, body, wasMasked],
  );
  return rows[0];
};

// Newest first; the join on the conversation is the ownership check (FR-40g).
export const findMessages = async (client, userId, conversationId, { cursor, limit }) => {
  const { rows } = await client.query(
    `SELECT ${MESSAGE_COLUMNS}
       FROM messages m
       JOIN conversations c ON c.id = m.conversation_id
      WHERE m.conversation_id = $2
        AND (c.buyer_id = $1 OR c.farmer_id = $1)
        AND ($3::bigint IS NULL OR m.id < $3)
      ORDER BY m.id DESC
      LIMIT $4`,
    [userId, conversationId, cursor, limit],
  );
  return rows;
};

// Whether the recipient already has an unread message from this sender, asked before the new
// message is inserted. One notice per unread run is enough (FR-37a). The read marker stays in SQL:
// a JavaScript Date would drop its microseconds.
export const hasUnreadFrom = async (client, conversationId, senderId) => {
  const { rows } = await client.query(
    `SELECT EXISTS (
       SELECT 1
         FROM messages m
         JOIN conversations c ON c.id = m.conversation_id
        WHERE m.conversation_id = $1 AND m.sender_id = $2
          AND m.created_at > coalesce(
                CASE WHEN c.buyer_id = $2 THEN c.farmer_last_read_at ELSE c.buyer_last_read_at END,
                '-infinity')
     ) AS unread`,
    [conversationId, senderId],
  );
  return rows[0].unread;
};

// Staff only, after the linked-case check (FR-13f). Oldest first, as a transcript reads.
export const findTranscriptMessages = async (client, conversationId, { cursor, limit }) => {
  const { rows } = await client.query(
    `SELECT ${MESSAGE_COLUMNS}
       FROM messages m
      WHERE m.conversation_id = $1
        AND ($2::bigint IS NULL OR m.id > $2)
      ORDER BY m.id
      LIMIT $3`,
    [conversationId, cursor, limit],
  );
  return rows;
};
