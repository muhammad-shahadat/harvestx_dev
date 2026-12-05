// FR-28d to FR-28f, decision 5. A quantity adjustment belongs to its order, through the pickup
// record. The pickup writes it (staff, the route requires `logistics`); the order's buyer decides
// an excess. Buyer queries join the order and filter by its buyer. Writes act on a row whose order
// the caller has locked: the order first, then the adjustment.

const COLUMNS = `qa.id, qa.order_id, qa.pickup_record_id, qa.kind, qa.ordered_qty, qa.actual_qty,
         qa.within_tolerance, qa.extra_charge, qa.buyer_decision, qa.price_adjustment,
         qa.refund_id, qa.created_at, qa.updated_at`;

// FR-28d: what the collected quantity means for the order, all from its current snapshot. The
// tolerance is the snapshot's own copy (FR-38b), never today's setting. `extra_charge` is what the
// buyer would owe for the larger quantity, worked out exactly as the next snapshot will be
// (orderSnapshotModel.insertNextSnapshot), so the amount shown is the amount charged (decision 5).
// `fits` is false when that larger total would not fit its column.
export const measurePickup = async (client, orderId, actualQuantity) => {
  const { rows } = await client.query(
    `WITH base AS (
       SELECT s.quantity AS ordered, $2::numeric AS actual, s.unit_price, s.platform_charge,
              s.delivery_charge, s.discount, s.total_payable, s.quantity_tolerance_pct,
              s.settings_used, round($2::numeric * s.unit_price, 2) AS new_subtotal
         FROM orders o
         JOIN order_snapshots s ON s.id = o.current_snapshot_id
        WHERE o.id = $1
     ),
     charged AS (
       SELECT b.*,
              CASE b.settings_used #>> '{platform_charge,value,mode}'
                WHEN 'flat'    THEN (b.settings_used #>> '{platform_charge,value,amount}')::numeric
                WHEN 'percent' THEN round(b.new_subtotal
                                          * (b.settings_used #>> '{platform_charge,value,rate}')::numeric, 2)
              END AS new_platform_charge
         FROM base b
     ),
     totals AS (
       SELECT c.*,
              greatest(c.new_subtotal + c.new_platform_charge + coalesce(c.delivery_charge, 0)
                       - c.discount, 0) AS new_total
         FROM charged c
     )
     SELECT ordered::text AS ordered_qty, actual::text AS actual_qty,
            CASE WHEN actual < ordered THEN 'shortage'
                 WHEN actual > ordered THEN 'excess' END AS kind,
            abs(actual - ordered) * 100 <= ordered * quantity_tolerance_pct AS within_tolerance,
            quantity_tolerance_pct::text AS tolerance_pct,
            greatest(actual - ordered, 0)::numeric(14,3)::text AS excess_qty,
            round(greatest(ordered - actual, 0) * unit_price, 2)::numeric(14,2)::text
              AS shortage_value,
            new_total <= 999999999999.99 AND new_subtotal + new_platform_charge <= 999999999999.99
              AS fits,
            CASE WHEN new_total <= 999999999999.99
                  AND new_subtotal + new_platform_charge <= 999999999999.99
                 THEN greatest(new_total - total_payable, 0)::numeric(14,2)::text END
              AS extra_charge
       FROM totals`,
    [orderId, actualQuantity],
  );
  return rows[0] ?? null;
};

export const insertQuantityAdjustment = async (
  client,
  { orderId, pickupRecordId, orderedQty, actualQty, kind, withinTolerance, extraCharge,
    buyerDecision, priceAdjustment, refundId },
) => {
  const { rows } = await client.query(
    `INSERT INTO quantity_adjustments AS qa (order_id, pickup_record_id, ordered_qty, actual_qty,
                                             kind, within_tolerance, extra_charge, buyer_decision,
                                             price_adjustment, refund_id)
     VALUES ($1, $2, $3::numeric, $4::numeric, $5, $6, $7::numeric, $8, $9::numeric, $10)
     RETURNING ${COLUMNS}`,
    [
      orderId,
      pickupRecordId,
      orderedQty,
      actualQty,
      kind,
      withinTolerance,
      extraCharge,
      buyerDecision,
      priceAdjustment,
      refundId,
    ],
  );
  return rows[0];
};

// The order an adjustment belongs to, read before the order is locked. The buyer's only: anyone
// else, the farmer included, finds nothing (FR-40g).
export const findBuyerAdjustmentOrderId = async (client, buyerId, adjustmentId) => {
  const { rows } = await client.query(
    `SELECT qa.order_id
       FROM quantity_adjustments qa
       JOIN orders o ON o.id = qa.order_id
      WHERE qa.id = $2 AND o.buyer_id = $1`,
    [buyerId, adjustmentId],
  );
  return rows[0]?.order_id ?? null;
};

// Call after the order is locked.
export const lockAdjustment = async (client, orderId, adjustmentId) => {
  const { rows } = await client.query(
    `SELECT id, order_id, kind, within_tolerance, ordered_qty::text AS ordered_qty,
            actual_qty::text AS actual_qty,
            (actual_qty - ordered_qty)::numeric(14,3)::text AS excess_qty,
            extra_charge::text AS extra_charge, buyer_decision
       FROM quantity_adjustments
      WHERE id = $2 AND order_id = $1
        FOR UPDATE`,
    [orderId, adjustmentId],
  );
  return rows[0] ?? null;
};

// FR-28e. Conditional on the decision still being open, so it is made once. An approved excess
// changes the order's value by the extra charge.
export const decideAdjustment = async (client, adjustmentId, decision) => {
  const { rowCount } = await client.query(
    `UPDATE quantity_adjustments
        SET buyer_decision = $2,
            price_adjustment = CASE WHEN $2 = 'approved' THEN extra_charge ELSE 0 END
      WHERE id = $1 AND buyer_decision = 'pending'`,
    [adjustmentId, decision],
  );
  return rowCount > 0;
};

// FR-28e, decision 5: the buyer's decision on an excess beyond tolerance, if the order has one.
// Staff only (shipment status updates, behind `logistics`); call with the order locked.
export const findExcessDecision = async (client, orderId) => {
  const { rows } = await client.query(
    `SELECT buyer_decision
       FROM quantity_adjustments
      WHERE order_id = $1 AND kind = 'excess' AND NOT within_tolerance`,
    [orderId],
  );
  return rows[0]?.buyer_decision ?? null;
};

export const findBuyerAdjustment = async (client, buyerId, adjustmentId) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}
       FROM quantity_adjustments qa
       JOIN orders o ON o.id = qa.order_id
      WHERE qa.id = $2 AND o.buyer_id = $1`,
    [buyerId, adjustmentId],
  );
  return rows[0] ?? null;
};
