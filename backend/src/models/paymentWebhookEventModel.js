// FR-24b. Provider callbacks. The unique provider_event_id stores each callback once however often
// the provider sends it; processed_at marks the one transaction that applied it.

// Returns the stored event, new or already there. A resent callback for another payment is not
// stored again; the caller sees the first one.
export const recordWebhookEvent = async (client, { provider, eventId, paymentId, payload }) => {
  const { rows } = await client.query(
    `INSERT INTO payment_webhook_events (provider, provider_event_id, payment_id, payload)
     VALUES ($1, $2, $3, $4::jsonb)
     ON CONFLICT (provider_event_id) DO NOTHING
     RETURNING id, payment_id, processed_at`,
    [provider, eventId, paymentId, JSON.stringify(payload)],
  );
  if (rows[0]) {
    return rows[0];
  }
  const existing = await client.query(
    `SELECT id, payment_id, processed_at
       FROM payment_webhook_events
      WHERE provider_event_id = $1 AND provider = $2`,
    [eventId, provider],
  );
  return existing.rows[0] ?? null;
};

// Two deliveries of one callback meet here: the second waits, then finds it processed.
export const lockWebhookEvent = async (client, id) => {
  const { rows } = await client.query(
    `SELECT id, payment_id, processed_at
       FROM payment_webhook_events
      WHERE id = $1
        FOR UPDATE`,
    [id],
  );
  return rows[0] ?? null;
};

export const markWebhookEventProcessed = async (client, id, processingError) => {
  await client.query(
    `UPDATE payment_webhook_events SET processed_at = now(), processing_error = $2
      WHERE id = $1 AND processed_at IS NULL`,
    [id, processingError],
  );
};
