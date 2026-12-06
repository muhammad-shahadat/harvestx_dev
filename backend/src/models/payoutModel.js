// FR-32. Every attempt is a row of its own and is never removed (FR-32c). Writes happen under the
// order's lock. Lock order: order, settlement, payout method, payout.

const COLUMNS = `p.id, p.settlement_id, p.order_id, p.farmer_id, p.payout_method_id, p.amount,
         p.currency, p.status, p.channel, p.reference, p.paid_on, p.attempt_no, p.retry_of_id,
         p.reason, p.recorded_by, p.created_at, p.updated_at`;

// What a farmer reads: no staff ids.
const FARMER_COLUMNS = `p.id, p.settlement_id, st.version AS settlement_version, p.order_id,
         o.order_number, p.amount, p.currency, p.status, p.channel, p.reference, p.paid_on,
         p.attempt_no, p.retry_of_id, p.reason, p.created_at, p.updated_at`;

const FARMER_JOINS = `FROM payouts p
       JOIN settlements st ON st.id = p.settlement_id
       JOIN orders o ON o.id = p.order_id`;

// FR-32d: what may still be paid out. The database's cap (schema_extras.sql) counts the payouts of
// one settlement version only, so this counts every payout of the order, whatever its version,
// that is paid or still on its way, against the current net payable. `exceeded` is for a payout
// already counted; `fits` for a new one of `amount`.
export const findPayoutRoom = async (client, orderId, amount = null) => {
  const { rows } = await client.query(
    `SELECT greatest(st.net_payable - c.committed, 0)::numeric(14,2)::text AS available,
            c.committed > st.net_payable AS exceeded,
            c.committed + coalesce($2::numeric, 0) <= st.net_payable AS fits,
            c.paid > st.net_payable AS overpaid,
            c.paid::text AS paid_out, st.net_payable::text AS net_payable, st.id AS settlement_id
       FROM settlements st
      CROSS JOIN LATERAL (
        SELECT coalesce(sum(amount) FILTER (WHERE status IN ('pending', 'processing', 'paid')), 0)
                 ::numeric(14,2) AS committed,
               coalesce(sum(amount) FILTER (WHERE status = 'paid'), 0)::numeric(14,2) AS paid
          FROM payouts WHERE order_id = st.order_id
      ) c
      WHERE st.order_id = $1 AND st.is_current`,
    [orderId, amount],
  );
  return rows[0] ?? null;
};

export const findOpenPayoutId = async (client, orderId) => {
  const { rows } = await client.query(
    `SELECT id FROM payouts WHERE order_id = $1 AND status IN ('pending', 'processing') LIMIT 1`,
    [orderId],
  );
  return rows[0]?.id ?? null;
};

// FR-32c: failed or reversed attempts that nothing has re-initiated yet.
export const findUnretriedPayoutIds = async (client, orderId) => {
  const { rows } = await client.query(
    `SELECT p.id FROM payouts p
      WHERE p.order_id = $1 AND p.status IN ('failed', 'reversed')
        AND NOT EXISTS (SELECT 1 FROM payouts r WHERE r.retry_of_id = p.id)`,
    [orderId],
  );
  return rows.map((row) => row.id);
};

export const findOrderPayout = async (client, orderId, payoutId) => {
  const { rows } = await client.query(
    `SELECT p.id, p.status, p.attempt_no,
            EXISTS (SELECT 1 FROM payouts r WHERE r.retry_of_id = p.id) AS already_retried
       FROM payouts p
      WHERE p.order_id = $1 AND p.id = $2`,
    [orderId, payoutId],
  );
  return rows[0] ?? null;
};

export const insertPayout = async (
  client,
  { settlementId, orderId, farmerId, payoutMethodId, amount, channel, attemptNo, retryOfId, reason,
    recordedBy },
) => {
  const { rows } = await client.query(
    `INSERT INTO payouts (settlement_id, order_id, farmer_id, payout_method_id, amount, channel,
                          attempt_no, retry_of_id, reason, recorded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING id`,
    [
      settlementId,
      orderId,
      farmerId,
      payoutMethodId,
      amount,
      channel,
      attemptNo,
      retryOfId,
      reason,
      recordedBy,
    ],
  );
  return rows[0].id;
};

export const findPayoutOrderId = async (client, payoutId) => {
  const { rows } = await client.query('SELECT order_id FROM payouts WHERE id = $1', [payoutId]);
  return rows[0]?.order_id ?? null;
};

export const lockPayout = async (client, orderId, payoutId) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS} FROM payouts p WHERE p.order_id = $1 AND p.id = $2 FOR UPDATE`,
    [orderId, payoutId],
  );
  return rows[0] ?? null;
};

// Conditional on the status the caller saw. A value left null keeps what the row holds.
export const setPayoutStatus = async (
  client,
  payoutId,
  { from, to, reference = null, paidOn = null, reason = null, recordedBy },
) => {
  const { rowCount } = await client.query(
    `UPDATE payouts
        SET status = $3, reference = coalesce($4, reference), paid_on = coalesce($5::date, paid_on),
            reason = coalesce($6, reason), recorded_by = $7
      WHERE id = $1 AND status = $2`,
    [payoutId, from, to, reference, paidOn, reason, recordedBy],
  );
  return rowCount > 0;
};

export const isPastOrToday = async (client, date) => {
  const { rows } = await client.query('SELECT $1::date <= dhaka_today() AS ok', [date]);
  return rows[0].ok;
};

// --- Farmer (own rows only) -----------------------------------------------------------------------

export const countFarmerPayouts = async (client, farmerId) => {
  const { rows } = await client.query(
    'SELECT count(*)::int AS total FROM payouts WHERE farmer_id = $1',
    [farmerId],
  );
  return rows[0].total;
};

export const findFarmerPayouts = async (client, farmerId, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${FARMER_COLUMNS}
       ${FARMER_JOINS}
      WHERE p.farmer_id = $1
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT $2 OFFSET $3`,
    [farmerId, limit, offset],
  );
  return rows;
};

export const findFarmerOrderPayouts = async (client, farmerId, orderId) => {
  const { rows } = await client.query(
    `SELECT ${FARMER_COLUMNS}
       ${FARMER_JOINS}
      WHERE p.farmer_id = $1 AND p.order_id = $2
      ORDER BY p.created_at, p.id`,
    [farmerId, orderId],
  );
  return rows;
};

// --- Staff (the routes require `payouts`) ---------------------------------------------------------

const STAFF_FILTER = `($1::payout_status IS NULL OR p.status = $1)
        AND ($2::uuid IS NULL OR p.order_id = $2)
        AND ($3::uuid IS NULL OR p.farmer_id = $3)`;

const filterValues = ({ status, orderId, farmerId }) => [status, orderId, farmerId];

export const countPayoutsForStaff = async (client, filter) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM payouts p WHERE ${STAFF_FILTER}`,
    filterValues(filter),
  );
  return rows[0].total;
};

export const findPayoutsForStaff = async (client, filter, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS} FROM payouts p
      WHERE ${STAFF_FILTER}
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT $4 OFFSET $5`,
    [...filterValues(filter), limit, offset],
  );
  return rows;
};

export const findPayoutForStaff = async (client, payoutId) => {
  const { rows } = await client.query(`SELECT ${COLUMNS} FROM payouts p WHERE p.id = $1`, [
    payoutId,
  ]);
  return rows[0] ?? null;
};

export const findOrderPayoutsForStaff = async (client, orderId) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS} FROM payouts p WHERE p.order_id = $1 ORDER BY p.created_at, p.id`,
    [orderId],
  );
  return rows;
};
