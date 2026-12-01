// FR-14e. Call inside the transaction that stores the masked text. The raw text is never kept.
export const insertMaskingEvent = async (client, { userId, context, sourceId, kinds }) => {
  await client.query(
    `INSERT INTO masking_events (user_id, context, source_id, matched_kinds)
     VALUES ($1, $2, $3, $4)`,
    [userId, context, sourceId, kinds],
  );
};
