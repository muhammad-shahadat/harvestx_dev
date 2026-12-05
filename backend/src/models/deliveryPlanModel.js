// FR-26c, FR-26d. One plan per order, set by operations staff. Every function here is staff only:
// the route requires `logistics`, and the caller holds the order row lock.

const COLUMNS = `order_id, delivery_charge, pickup_window_start, pickup_window_end,
         delivery_window_start, delivery_window_end, set_by, set_at, updated_at`;

export const findDeliveryPlan = async (client, orderId) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS} FROM order_delivery_plans WHERE order_id = $1`,
    [orderId],
  );
  return rows[0] ?? null;
};

// A second PUT replaces the plan; set_by and set_at then name the latest setter. Instants arrive
// as ISO 8601 text with a zone and PostgreSQL parses them, so no precision is lost in JS.
export const upsertDeliveryPlan = async (client, orderId, plan, setBy) => {
  const { rows } = await client.query(
    `INSERT INTO order_delivery_plans (order_id, delivery_charge, pickup_window_start,
                                       pickup_window_end, delivery_window_start,
                                       delivery_window_end, set_by)
     VALUES ($1, $2, $3::timestamptz, $4::timestamptz, $5::timestamptz, $6::timestamptz, $7)
     ON CONFLICT (order_id) DO UPDATE
        SET delivery_charge = EXCLUDED.delivery_charge,
            pickup_window_start = EXCLUDED.pickup_window_start,
            pickup_window_end = EXCLUDED.pickup_window_end,
            delivery_window_start = EXCLUDED.delivery_window_start,
            delivery_window_end = EXCLUDED.delivery_window_end,
            set_by = EXCLUDED.set_by,
            set_at = now()
     RETURNING ${COLUMNS}`,
    [
      orderId,
      plan.deliveryCharge,
      plan.pickupWindowStart,
      plan.pickupWindowEnd,
      plan.deliveryWindowStart,
      plan.deliveryWindowEnd,
      setBy,
    ],
  );
  return rows[0];
};
