// FR-38c. Staff only: every route requires `reconciliation`, so there is no owner filter.

// Where each record type lives. Chosen by name from this list, never built from input.
const RECORDS = {
  payment: 'SELECT amount FROM payments WHERE id = $1',
  refund: 'SELECT amount FROM refunds WHERE id = $1',
  payout: 'SELECT amount FROM payouts WHERE id = $1',
};

// The system amount is copied from our own record in SQL, never taken from the client. Nothing is
// inserted if there is no such record.
export const insertReconciliationItem = async (
  client,
  { recordType, recordId, providerRef, providerAmount, discrepancy },
) => {
  if (!Object.hasOwn(RECORDS, recordType)) {
    throw new Error(`Unknown record type: ${recordType}`);
  }
  const { rows } = await client.query(
    `INSERT INTO reconciliation_items (record_type, record_id, provider_ref, system_amount,
                                       provider_amount, discrepancy)
     SELECT $2::text, $1::uuid, $3::text, src.amount, $4::numeric, $5::text
       FROM (${RECORDS[recordType]}) src
     RETURNING id`,
    [recordId, recordType, providerRef, providerAmount, discrepancy],
  );
  return rows[0]?.id ?? null;
};

// What the record says today, beside the amount noted when the item was opened.
const SELECT = `SELECT i.id, i.record_type, i.record_id, i.provider_ref, i.system_amount,
            i.provider_amount, i.discrepancy, i.status, i.resolution_note, i.resolved_by,
            u.full_name AS resolved_by_name, i.resolved_at, i.created_at, i.updated_at,
            CASE WHEN o.id IS NULL THEN NULL ELSE json_build_object(
              'order_id', o.id, 'order_number', o.order_number,
              'amount', coalesce(p.amount, f.amount, y.amount)::text,
              'status', coalesce(p.status::text, f.status::text, y.status::text),
              'provider_ref', coalesce(p.provider_txn_id, f.provider_refund_ref, y.reference))
            END AS record
       FROM reconciliation_items i
       LEFT JOIN payments p ON i.record_type = 'payment' AND p.id = i.record_id
       LEFT JOIN refunds f  ON i.record_type = 'refund'  AND f.id = i.record_id
       LEFT JOIN payouts y  ON i.record_type = 'payout'  AND y.id = i.record_id
       LEFT JOIN orders o   ON o.id = coalesce(p.order_id, f.order_id, y.order_id)
       LEFT JOIN users u    ON u.id = i.resolved_by`;

const FILTER = `($1::text IS NULL OR i.status = $1)
        AND ($2::text IS NULL OR i.record_type = $2)
        AND ($3::uuid IS NULL OR i.record_id = $3)`;

const filterValues = ({ status, recordType, recordId }) => [status, recordType, recordId];

export const countReconciliationItems = async (client, filter) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM reconciliation_items i WHERE ${FILTER}`,
    filterValues(filter),
  );
  return rows[0].total;
};

// Open items first, the oldest at the top.
export const findReconciliationItems = async (client, filter, { limit, offset }) => {
  const { rows } = await client.query(
    `${SELECT}
      WHERE ${FILTER}
      ORDER BY i.status = 'resolved', i.created_at, i.id
      LIMIT $4 OFFSET $5`,
    [...filterValues(filter), limit, offset],
  );
  return rows;
};

export const findReconciliationItem = async (client, itemId) => {
  const { rows } = await client.query(`${SELECT} WHERE i.id = $1`, [itemId]);
  return rows[0] ?? null;
};

// Conditional, so of two resolutions sent at once only one takes the row.
export const markItemResolved = async (client, itemId, { note, resolvedBy }) => {
  const { rowCount } = await client.query(
    `UPDATE reconciliation_items
        SET status = 'resolved', resolution_note = $2, resolved_by = $3, resolved_at = now(),
            updated_at = now()
      WHERE id = $1 AND status = 'open'`,
    [itemId, note, resolvedBy],
  );
  return rowCount > 0;
};
