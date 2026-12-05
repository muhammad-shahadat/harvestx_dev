// FR-31d, FR-31h, FR-25e. Settlements are written by step 20; a refund that relates to product
// value only adds a new version with the refund deducted. Staff only (the routes require a
// permission); call with the order locked. Lock order: order, refund, settlement.

export const lockCurrentSettlement = async (client, orderId) => {
  const { rows } = await client.query(
    `SELECT id, version, net_payable::text AS net_payable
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
