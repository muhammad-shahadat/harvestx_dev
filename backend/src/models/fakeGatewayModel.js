// API_PLAN decision 3. What the fake gateway remembers, read from rows that exist anyway, so it
// survives a restart: the payment attempt it was given (payments, joined to the order for the
// buyer) and, once the buyer finished on its page, one append-only audit entry with the outcome.
// No table holds anything only the fake needs, and the payment row itself is never written here.

export const FAKE_OUTCOME_ACTION = 'fake_gateway.complete';

const SESSION_COLUMNS = `p.id, p.merchant_ref, p.amount::text AS amount, p.currency, p.status,
         o.buyer_id`;

export const findFakeSession = async (client, gateway, merchantRef) => {
  const { rows } = await client.query(
    `SELECT ${SESSION_COLUMNS}
       FROM payments p
       JOIN orders o ON o.id = p.order_id
      WHERE p.merchant_ref = $1 AND p.gateway = $2`,
    [merchantRef, gateway],
  );
  return rows[0] ?? null;
};

// The buyer's own attempt only; anyone else finds nothing. Two completions of one attempt meet on
// this lock. It is the only lock the transaction takes, so it cannot deadlock with the
// pool, order, payment order used by paymentService.js.
export const lockBuyerFakeSession = async (client, buyerId, gateway, merchantRef) => {
  const { rows } = await client.query(
    `SELECT ${SESSION_COLUMNS}
       FROM payments p
       JOIN orders o ON o.id = p.order_id
      WHERE p.merchant_ref = $1 AND p.gateway = $2 AND o.buyer_id = $3
        FOR UPDATE OF p`,
    [merchantRef, gateway, buyerId],
  );
  return rows[0] ?? null;
};

// The first outcome is the only one: completion writes at most one, under the lock above.
export const findFakeOutcome = async (client, paymentId) => {
  const { rows } = await client.query(
    `SELECT a.new_values
       FROM audit_entries a
      WHERE a.entity_type = 'payment' AND a.entity_id = $1 AND a.action = $2
      ORDER BY a.id
      LIMIT 1`,
    [String(paymentId), FAKE_OUTCOME_ACTION],
  );
  return rows[0]?.new_values ?? null;
};
