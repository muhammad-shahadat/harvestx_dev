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

// --- Refunds (FR-25a) -----------------------------------------------------------------------------
//
// The provider's record of a refund is one append-only audit entry about the refund, written by
// the gateway (no acting user). Refunds of one payment meet on the payment row lock below, the
// only lock their transaction takes.

export const FAKE_REFUND_ACTION = 'fake_gateway.refund';

export const lockFakeSession = async (client, gateway, merchantRef) => {
  const { rows } = await client.query(
    `SELECT ${SESSION_COLUMNS}
       FROM payments p
       JOIN orders o ON o.id = p.order_id
      WHERE p.merchant_ref = $1 AND p.gateway = $2
        FOR UPDATE OF p`,
    [merchantRef, gateway],
  );
  return rows[0] ?? null;
};

// What the provider answered for this refund reference before, if anything.
export const findFakeRefund = async (client, refundRef) => {
  const { rows } = await client.query(
    `SELECT a.new_values
       FROM audit_entries a
      WHERE a.entity_type = 'refund' AND a.entity_id = $1 AND a.action = $2
      ORDER BY a.id
      LIMIT 1`,
    [refundRef, FAKE_REFUND_ACTION],
  );
  return rows[0]?.new_values ?? null;
};

// The provider never gives back more than it took: earlier refunds of this payment plus this one
// must stay within what was charged. The sum is done in SQL, never in a JS float.
export const fitsFakeCapture = async (client, merchantRef, captured, amount) => {
  const { rows } = await client.query(
    `SELECT coalesce(sum((a.new_values ->> 'amount')::numeric), 0) + $3::numeric <= $2::numeric
              AS fits
       FROM audit_entries a
      WHERE a.entity_type = 'refund' AND a.action = $4
        AND a.new_values ->> 'merchant_ref' = $1
        AND a.new_values ->> 'status' = 'processed'`,
    [merchantRef, captured, amount, FAKE_REFUND_ACTION],
  );
  return rows[0].fits;
};

export const insertFakeRefund = (client, refundRef, outcome) =>
  client.query(
    `INSERT INTO audit_entries (actor_type, action, entity_type, entity_id, new_values)
     VALUES ('gateway', $1, 'refund', $2, $3::jsonb)`,
    [FAKE_REFUND_ACTION, refundRef, JSON.stringify(outcome)],
  );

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
