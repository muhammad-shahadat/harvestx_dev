// FR-27c to FR-27e. One preparation per order, written by the order's farmer. Not masked (FR-14f).

const COLUMNS = `pp.order_id, pp.pickup_location, pp.pickup_window_start, pp.pickup_window_end,
         pp.packaging_details, pp.package_count, pp.ready_at, pp.created_at, pp.updated_at`;

export const findFarmerPickupPreparation = async (client, farmerId, orderId) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}
       FROM pickup_preparations pp
       JOIN orders o ON o.id = pp.order_id
      WHERE o.id = $2 AND o.farmer_id = $1`,
    [farmerId, orderId],
  );
  return rows[0] ?? null;
};

// Staff only (the route requires `logistics`).
export const findPickupPreparationForStaff = async (client, orderId) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS} FROM pickup_preparations pp WHERE pp.order_id = $1`,
    [orderId],
  );
  return rows[0] ?? null;
};

// A second PUT replaces the details; ready_at stays.
export const upsertPickupPreparation = async (client, farmerId, orderId, preparation) => {
  await client.query(
    `INSERT INTO pickup_preparations (order_id, pickup_location, pickup_window_start,
                                      pickup_window_end, packaging_details, package_count)
     SELECT o.id, $3, $4::timestamptz, $5::timestamptz, $6, $7::integer
       FROM orders o
      WHERE o.id = $2 AND o.farmer_id = $1
     ON CONFLICT (order_id) DO UPDATE
        SET pickup_location = EXCLUDED.pickup_location,
            pickup_window_start = EXCLUDED.pickup_window_start,
            pickup_window_end = EXCLUDED.pickup_window_end,
            packaging_details = EXCLUDED.packaging_details,
            package_count = EXCLUDED.package_count`,
    [
      farmerId,
      orderId,
      preparation.pickupLocation,
      preparation.pickupWindowStart,
      preparation.pickupWindowEnd,
      preparation.packagingDetails,
      preparation.packageCount,
    ],
  );
};

export const markPickupReady = async (client, farmerId, orderId) => {
  await client.query(
    `UPDATE pickup_preparations pp
        SET ready_at = now()
       FROM orders o
      WHERE pp.order_id = $2 AND o.id = pp.order_id AND o.farmer_id = $1`,
    [farmerId, orderId],
  );
};
