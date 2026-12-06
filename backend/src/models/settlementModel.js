// FR-31d, FR-31h, FR-25e, FR-30h. The first version is written when the delivery is accepted or
// its complaint resolved; a later refund of product value adds a version with it deducted. Rows
// belong to an order the caller has verified and locked. Lock order: order, refund, settlement.

export const lockCurrentSettlement = async (client, orderId) => {
  const { rows } = await client.query(
    `SELECT id, version, quantity_basis, net_payable::text AS net_payable, eligibility, hold_reason
       FROM settlements
      WHERE order_id = $1 AND is_current
        FOR UPDATE`,
    [orderId],
  );
  return rows[0] ?? null;
};

// The current version is retired and the next one copies it with `amount` more deducted. The
// arithmetic stays in SQL (net_payable is a generated column).
// Two statements: the one-current unique index must see the old version retired first.
export const insertSettlementWithRefund = async (client, settlementId, amount) => {
  await client.query('UPDATE settlements SET is_current = false WHERE id = $1 AND is_current', [
    settlementId,
  ]);
  const { rows } = await client.query(
    `INSERT INTO settlements (order_id, version, quantity_basis, quantity, unit_price,
                              product_value, commission_rate, commission_amount,
                              refunds_deducted, adjustments_deducted, eligibility, hold_reason)
     SELECT order_id, version + 1, quantity_basis, quantity, unit_price, product_value,
            commission_rate, commission_amount, refunds_deducted + $2::numeric,
            adjustments_deducted, eligibility, hold_reason
       FROM settlements
      WHERE id = $1
     RETURNING id, order_id, version, refunds_deducted::text AS refunds_deducted,
               net_payable::text AS net_payable`,
    [settlementId, amount],
  );
  return rows[0] ?? null;
};

// Decision 14: what the farmer has already been paid for this order, against any version, and
// whether that is more than the new net payable.
export const findOverpayment = async (client, orderId, netPayable) => {
  const { rows } = await client.query(
    `SELECT coalesce(sum(amount), 0)::numeric(14,2)::text AS paid_out,
            coalesce(sum(amount), 0) > $2::numeric AS is_overpaid
       FROM payouts
      WHERE order_id = $1 AND status = 'paid'`,
    [orderId, netPayable],
  );
  return rows[0];
};

// A pickup shortage lowers the product value itself, so its refund is never deducted as well.
const NOT_PICKUP_SHORTAGE = `NOT EXISTS (SELECT 1 FROM quantity_adjustments qa
                         WHERE qa.refund_id = r.id AND qa.kind = 'shortage')`;

// FR-31d, FR-31e: the statement of an order, from its own snapshot (FR-38b). The quantity is the
// agreed one, unless pickup changed what the buyer pays for: a shortage beyond tolerance, or an
// approved excess (already in the snapshot). No delivery or platform charge enters it.
const DRAFT = `WITH base AS (
       SELECT o.id AS order_id, s.unit_price, s.commission_rate,
              coalesce(sh.actual_qty, s.quantity) AS quantity,
              greatest(s.subtotal + coalesce(sh.price_adjustment, 0), 0)::numeric(14,2)
                AS product_value,
              CASE WHEN sh.id IS NOT NULL
                     OR EXISTS (SELECT 1 FROM quantity_adjustments qa
                                 WHERE qa.order_id = o.id AND qa.kind = 'excess'
                                   AND qa.buyer_decision = 'approved')
                   THEN 'actual' ELSE 'accepted' END AS quantity_basis
         FROM orders o
         JOIN order_snapshots s ON s.id = o.current_snapshot_id
         LEFT JOIN quantity_adjustments sh
                ON sh.order_id = o.id AND sh.kind = 'shortage' AND NOT sh.within_tolerance
        WHERE o.id = $1
     ),
     draft AS (
       SELECT b.*, round(b.product_value * b.commission_rate, 2)::numeric(14,2)
                AS commission_amount,
              f.processed AS refunds_deducted, f.pending AS refunds_pending
         FROM base b
        CROSS JOIN LATERAL (
          SELECT coalesce(sum(r.amount) FILTER (WHERE r.status = 'processed'), 0)::numeric(14,2)
                   AS processed,
                 coalesce(sum(r.amount) FILTER (WHERE r.status IN ('requested', 'approved')), 0)
                   ::numeric(14,2) AS pending
            FROM refunds r
           WHERE r.order_id = b.order_id AND r.affects_product_value AND ${NOT_PICKUP_SHORTAGE}
        ) f
     )`;

// What can still be taken from the farmer's share before it would fall below zero, counting
// refunds that are decided but not yet paid back.
export const findFarmerShare = async (client, orderId) => {
  const { rows } = await client.query(
    `${DRAFT}
     SELECT greatest(product_value - commission_amount - refunds_deducted - refunds_pending, 0)
              ::numeric(14,2)::text AS available
       FROM draft`,
    [orderId],
  );
  return rows[0].available;
};

// FR-31h: the first version. UNIQUE (order_id, version) refuses a second one.
export const insertFirstSettlement = async (client, orderId, adjustment) => {
  await client.query(
    `${DRAFT}
     INSERT INTO settlements (order_id, version, quantity_basis, quantity, unit_price,
                              product_value, commission_rate, commission_amount,
                              refunds_deducted, adjustments_deducted, eligibility)
     SELECT order_id, 1, quantity_basis, quantity, unit_price, product_value, commission_rate,
            commission_amount, refunds_deducted, $2::numeric, 'eligible'
       FROM draft`,
    [orderId, adjustment],
  );
};

export const findCurrentSettlement = async (client, orderId) => {
  const { rows } = await client.query(
    `SELECT id, order_id, version, quantity_basis, quantity, unit_price, product_value,
            commission_rate, commission_amount, refunds_deducted, adjustments_deducted,
            net_payable, eligibility, hold_reason
       FROM settlements
      WHERE order_id = $1 AND is_current`,
    [orderId],
  );
  return rows[0] ?? null;
};

// --- Statements as read (FR-31d, FR-31h, FR-32e) --------------------------------------------------

// Payouts of every version of the order count: a new version does not forget money already sent.
const PAYOUT_TOTALS = `CROSS JOIN LATERAL (
         SELECT coalesce(sum(p.amount) FILTER (WHERE p.status = 'paid'), 0)::numeric(14,2) AS paid,
                coalesce(sum(p.amount) FILTER (WHERE p.status IN ('pending', 'processing')), 0)
                  ::numeric(14,2) AS in_progress
           FROM payouts p WHERE p.order_id = st.order_id
       ) t`;

const OUTSTANDING = 'greatest(st.net_payable - t.paid - t.in_progress, 0)';

const STATEMENT_COLUMNS = `st.id, st.order_id, o.order_number, st.version, st.quantity_basis,
         st.quantity, st.unit_price, st.product_value, st.commission_rate, st.commission_amount,
         st.refunds_deducted, st.adjustments_deducted, st.net_payable, st.eligibility,
         st.hold_reason, st.computed_at, t.paid AS paid_total, t.in_progress AS in_progress_total,
         ${OUTSTANDING}::numeric(14,2) AS outstanding`;

const STATEMENT_JOINS = `FROM settlements st
       JOIN orders o ON o.id = st.order_id
       ${PAYOUT_TOTALS}`;

// FR-40g: the order's farmer only.
export const findFarmerStatement = async (client, farmerId, orderId) => {
  const { rows } = await client.query(
    `SELECT ${STATEMENT_COLUMNS}
       ${STATEMENT_JOINS}
      WHERE o.farmer_id = $1 AND st.order_id = $2 AND st.is_current`,
    [farmerId, orderId],
  );
  return rows[0] ?? null;
};

// Staff only (the routes require `payouts`).
export const findStatementForStaff = async (client, orderId) => {
  const { rows } = await client.query(
    `SELECT ${STATEMENT_COLUMNS}, o.farmer_id
       ${STATEMENT_JOINS}
      WHERE st.order_id = $1 AND st.is_current`,
    [orderId],
  );
  return rows[0] ?? null;
};

// The view is matched against fixed values; nothing of the input reaches the SQL text.
const VIEW_FILTER = `st.is_current
        AND ($1::text IS NULL
             OR ($1 IN ('eligible', 'held') AND st.eligibility = $1)
             OR ($1 = 'due' AND st.eligibility = 'eligible' AND ${OUTSTANDING} > 0))`;

export const countStatementsForStaff = async (client, view) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total ${STATEMENT_JOINS} WHERE ${VIEW_FILTER}`,
    [view],
  );
  return rows[0].total;
};

// FR-35c. Longest waiting first.
export const findStatementsForStaff = async (client, view, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${STATEMENT_COLUMNS}, o.farmer_id, m.status AS payout_method_status
       ${STATEMENT_JOINS}
       LEFT JOIN payout_methods m ON m.farmer_id = o.farmer_id AND m.status <> 'superseded'
      WHERE ${VIEW_FILTER}
      ORDER BY st.computed_at, st.id
      LIMIT $2 OFFSET $3`,
    [view, limit, offset],
  );
  return rows;
};

export const findSettlementOrderId = async (client, settlementId) => {
  const { rows } = await client.query('SELECT order_id FROM settlements WHERE id = $1', [
    settlementId,
  ]);
  return rows[0]?.order_id ?? null;
};

// FR-30h, FR-31g, FR-25e: the current version waits while a complaint is open or a refund of
// product value is still to be paid back. Only these two holds are set or lifted here.
export const syncSettlementHold = async (client, orderId) => {
  await client.query(
    `UPDATE settlements st
        SET eligibility = CASE WHEN h.reason IS NULL THEN 'eligible' ELSE 'held' END,
            hold_reason = h.reason
       FROM (SELECT CASE
               WHEN EXISTS (SELECT 1 FROM complaints c
                             WHERE c.order_id = $1 AND c.status <> 'resolved')
                 THEN 'open_complaint'
               WHEN EXISTS (SELECT 1 FROM refunds r
                             WHERE r.order_id = $1 AND r.affects_product_value
                               AND r.status IN ('requested', 'approved')
                               AND ${NOT_PICKUP_SHORTAGE})
                 THEN 'refund_pending'
             END AS reason) h
      WHERE st.order_id = $1 AND st.is_current
        AND (st.eligibility = 'eligible'
             OR st.hold_reason IN ('open_complaint', 'refund_pending'))
        AND st.hold_reason IS DISTINCT FROM h.reason`,
    [orderId],
  );
};

export const isPickupShortageRefund = async (client, refundId) => {
  const { rows } = await client.query(
    `SELECT EXISTS (SELECT 1 FROM quantity_adjustments
                     WHERE refund_id = $1 AND kind = 'shortage') AS found`,
    [refundId],
  );
  return rows[0].found;
};
