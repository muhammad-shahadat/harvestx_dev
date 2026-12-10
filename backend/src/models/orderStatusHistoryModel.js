// FR-21c, FR-21d. Append-only: rows are only ever inserted, in the transaction of the change.

export const insertStatusChange = async (
  client,
  { orderId, kind, from = null, to, actorType, actorId = null, reason = null },
) => {
  await client.query(
    `INSERT INTO order_status_history (order_id, status_kind, from_value, to_value, actor_type,
                                       actor_id, reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [orderId, kind, from, to, actorType, actorId, reason],
  );
};

// Who acted, as the parties may see it: the buyer, the farmer, or staff. A staff member's id is
// not theirs to know. Needs `h` (history) and `o` (its order).
const ACTOR_ROLE = `CASE WHEN h.actor_id IS NULL THEN NULL
              WHEN h.actor_id = o.buyer_id THEN 'buyer'
              WHEN h.actor_id = o.farmer_id THEN 'farmer'
              ELSE 'staff' END AS actor_role`;

// Oldest first, as a timeline reads. `cursor` is the last id the caller has seen.
export const findPartyHistory = async (client, userId, orderId, { cursor, limit }) => {
  const { rows } = await client.query(
    `SELECT h.id, h.status_kind, h.from_value, h.to_value, h.actor_type, ${ACTOR_ROLE},
            h.reason, h.created_at
       FROM order_status_history h
       JOIN orders o ON o.id = h.order_id
      WHERE o.id = $2 AND (o.buyer_id = $1 OR o.farmer_id = $1)
        -- FR-31c: what the farmer is paid out is not the buyer's business.
        AND (h.status_kind <> 'payout' OR o.farmer_id = $1)
        AND ($3::bigint IS NULL OR h.id > $3::bigint)
      ORDER BY h.id
      LIMIT $4`,
    [userId, orderId, cursor, limit],
  );
  return rows;
};

// Staff oversight (FR-2f): the whole timeline with the acting user's id.
export const findHistoryForAdmin = async (client, orderId) => {
  const { rows } = await client.query(
    `SELECT h.id, h.status_kind, h.from_value, h.to_value, h.actor_type, h.actor_id,
            ${ACTOR_ROLE}, h.reason, h.created_at
       FROM order_status_history h
       JOIN orders o ON o.id = h.order_id
      WHERE o.id = $1
      ORDER BY h.id`,
    [orderId],
  );
  return rows;
};
