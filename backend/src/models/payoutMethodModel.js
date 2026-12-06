// FR-31a to FR-31c, FR-40a. The encrypted account number leaves this file only through
// lockPayoutMethodSecret; every other read returns the last four digits.

const COLUMNS = `m.id, m.farmer_id, m.kind, m.provider, m.account_name, m.account_last4, m.branch,
         m.routing_number, m.status, m.verified_at, m.created_at, m.updated_at`;

// Decision 19: who may manage payout details. An order is still awaiting payment while it is in
// progress (a `requested` one is not) and a statement while it exceeds what has been paid out.
export const findPayoutAccess = async (client, farmerId) => {
  const { rows } = await client.query(
    `SELECT EXISTS (SELECT 1 FROM farmer_profiles WHERE user_id = $1) AS has_profile,
            EXISTS (SELECT 1 FROM orders o
                     WHERE o.farmer_id = $1
                       AND o.order_status IN ('changes_proposed', 'awaiting_aggregation',
                                              'awaiting_payment', 'confirmed',
                                              'cancellation_requested'))
            OR EXISTS (SELECT 1 FROM settlements st
                         JOIN orders o ON o.id = st.order_id
                        WHERE o.farmer_id = $1 AND st.is_current
                          AND st.net_payable > (SELECT coalesce(sum(p.amount), 0)
                                                  FROM payouts p
                                                 WHERE p.order_id = o.id AND p.status = 'paid'))
              AS awaiting_payment`,
    [farmerId],
  );
  return rows[0];
};

// Serialises one farmer's changes, so two submissions replace each other in turn instead of both
// finding no current row.
export const lockPayoutOwner = async (client, farmerId) => {
  // NO KEY: rows that only refer to the profile, such as a payout being written, are not held up.
  await client.query('SELECT user_id FROM farmer_profiles WHERE user_id = $1 FOR NO KEY UPDATE', [
    farmerId,
  ]);
};

export const findCurrentPayoutMethod = async (client, farmerId) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS} FROM payout_methods m
      WHERE m.farmer_id = $1 AND m.status <> 'superseded'`,
    [farmerId],
  );
  return rows[0] ?? null;
};

export const supersedePayoutMethod = async (client, farmerId) => {
  const { rows } = await client.query(
    `UPDATE payout_methods SET status = 'superseded'
      WHERE farmer_id = $1 AND status <> 'superseded'
     RETURNING id`,
    [farmerId],
  );
  return rows[0]?.id ?? null;
};

export const insertPayoutMethod = async (
  client,
  farmerId,
  { kind, provider, accountName, accountNumberEnc, accountLast4, branch, routingNumber },
) => {
  const { rows } = await client.query(
    `INSERT INTO payout_methods (farmer_id, kind, provider, account_name, account_number_enc,
                                 account_last4, branch, routing_number)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id`,
    [farmerId, kind, provider, accountName, accountNumberEnc, accountLast4, branch, routingNumber],
  );
  return rows[0].id;
};

// --- Staff (the routes require `payouts`) ---------------------------------------------------------

export const countPayoutMethodsForStaff = async (client, { status }) => {
  const { rows } = await client.query(
    'SELECT count(*)::int AS total FROM payout_methods m WHERE m.status = $1',
    [status],
  );
  return rows[0].total;
};

// Oldest first: it is a queue.
export const findPayoutMethodsForStaff = async (client, { status }, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}, u.full_name AS farmer_name, u.account_status AS farmer_account_status
       FROM payout_methods m
       JOIN user_public_profiles u ON u.id = m.farmer_id
      WHERE m.status = $1
      ORDER BY m.created_at, m.id
      LIMIT $2 OFFSET $3`,
    [status, limit, offset],
  );
  return rows;
};

export const findPayoutMethodForStaff = async (client, methodId) => {
  const { rows } = await client.query(`SELECT ${COLUMNS} FROM payout_methods m WHERE m.id = $1`, [
    methodId,
  ]);
  return rows[0] ?? null;
};

export const lockPayoutMethodForStaff = async (client, methodId) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS} FROM payout_methods m WHERE m.id = $1 FOR UPDATE`,
    [methodId],
  );
  return rows[0] ?? null;
};

// Shared lock: the row cannot be superseded while its number is being handed out.
export const lockPayoutMethodSecret = async (client, methodId) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}, m.account_number_enc FROM payout_methods m WHERE m.id = $1 FOR SHARE`,
    [methodId],
  );
  return rows[0] ?? null;
};

export const markPayoutMethodVerified = async (client, methodId, staffId) => {
  await client.query(
    `UPDATE payout_methods SET status = 'verified', verified_by = $2, verified_at = now()
      WHERE id = $1 AND status = 'pending_verification'`,
    [methodId, staffId],
  );
};

export const markPayoutMethodRejected = async (client, methodId) => {
  await client.query(
    `UPDATE payout_methods SET status = 'rejected'
      WHERE id = $1 AND status = 'pending_verification'`,
    [methodId],
  );
};

// FR-31b: the farmer's verified method, held until the payout is written, so it cannot be
// replaced in between. `farmerId` comes from the locked order.
export const lockVerifiedPayoutMethod = async (client, farmerId) => {
  const { rows } = await client.query(
    `SELECT id, kind FROM payout_methods
      WHERE farmer_id = $1 AND status = 'verified'
        FOR SHARE`,
    [farmerId],
  );
  return rows[0] ?? null;
};

export const isPayoutMethodStillVerified = async (client, methodId) => {
  const { rows } = await client.query(
    `SELECT id FROM payout_methods WHERE id = $1 AND status = 'verified' FOR SHARE`,
    [methodId],
  );
  return rows.length > 0;
};
