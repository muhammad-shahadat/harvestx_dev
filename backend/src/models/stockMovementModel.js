// listing_stock_movements is append-only (FR-20e to 20g): inserts and reads only.

export const insertManualMovement = async (client, farmerId, listingId, delta) => {
  const { rows } = await client.query(
    `INSERT INTO listing_stock_movements (listing_id, delta, reason, actor_id)
     SELECT id, $3::numeric, 'manual', $2
       FROM listings
      WHERE id = $1 AND farmer_id = $2
     RETURNING id, delta, reason, order_id, created_at`,
    [listingId, farmerId, delta],
  );
  return rows[0] ?? null;
};

// For an edit that sets the quantity outright. Call before the update, with the listing locked.
// SQL takes the difference, and an unchanged quantity writes nothing.
export const insertMovementToQuantity = async (client, farmerId, listingId, quantity) => {
  await client.query(
    `INSERT INTO listing_stock_movements (listing_id, delta, reason, actor_id)
     SELECT id, $3::numeric - available_quantity, 'manual', $2
       FROM listings
      WHERE id = $1 AND farmer_id = $2 AND available_quantity <> $3::numeric`,
    [listingId, farmerId, quantity],
  );
};

export const findStockMovements = async (client, farmerId, listingId, { cursor, limit }) => {
  const { rows } = await client.query(
    `SELECT m.id, m.delta, m.reason, m.order_id, m.created_at
       FROM listing_stock_movements m
       JOIN listings l ON l.id = m.listing_id
      WHERE m.listing_id = $1 AND l.farmer_id = $2 AND ($3::bigint IS NULL OR m.id < $3)
      ORDER BY m.id DESC
      LIMIT $4`,
    [listingId, farmerId, cursor, limit],
  );
  return rows;
};
