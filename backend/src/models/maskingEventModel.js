// FR-14e. Call inside the transaction that stores the masked text. The raw text is never kept.
export const insertMaskingEvent = async (client, { userId, context, sourceId, kinds }) => {
  await client.query(
    `INSERT INTO masking_events (user_id, context, source_id, matched_kinds)
     VALUES ($1, $2, $3, $4)`,
    [userId, context, sourceId, kinds],
  );
};

// FR-14e: repeat offenders, counted per user for the reports queue. $1 since, $2 one user.
const STAFF_FILTER = `($1::timestamptz IS NULL OR e.created_at >= $1)
        AND ($2::uuid IS NULL OR e.user_id = $2)`;

export const countMaskedUsers = async (client, { since, userId }) => {
  const { rows } = await client.query(
    `SELECT count(DISTINCT e.user_id)::int AS total FROM masking_events e WHERE ${STAFF_FILTER}`,
    [since, userId],
  );
  return rows[0].total;
};

export const findMaskingCountsByUser = async (client, { since, userId }, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT e.user_id, p.full_name, p.role, p.account_status,
            count(DISTINCT e.id)::int AS event_count,
            max(e.created_at) AS last_event_at,
            array_agg(DISTINCT k.kind ORDER BY k.kind) AS kinds,
            array_agg(DISTINCT e.context ORDER BY e.context) AS contexts
       FROM masking_events e
       CROSS JOIN LATERAL unnest(e.matched_kinds) AS k(kind)
       JOIN user_public_profiles p ON p.id = e.user_id
      WHERE ${STAFF_FILTER}
      GROUP BY e.user_id, p.full_name, p.role, p.account_status
      ORDER BY event_count DESC, e.user_id
      LIMIT $3 OFFSET $4`,
    [since, userId, limit, offset],
  );
  return rows;
};
