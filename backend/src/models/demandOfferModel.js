// FR-41. Step 11 only needs what a buyer does when starting a chat from an offer; the rest of the
// offer endpoints come in step 21.

// The offer is locked against edits until COMMIT. Only the buyer of the request finds it, so
// another buyer gets the same answer as for an offer that does not exist (FR-40g).
export const lockOfferForBuyer = async (client, buyerId, offerId) => {
  const { rows } = await client.query(
    `SELECT o.id, o.farmer_id, o.status, o.listing_id,
            (u.account_status = 'active' AND u.role = 'farmer') AS farmer_can_trade
       FROM demand_offers o
       JOIN demand_requests d ON d.id = o.demand_id
       JOIN users u           ON u.id = o.farmer_id
      WHERE o.id = $2
        AND d.buyer_id = $1
        AND d.status <> 'removed'
        AND o.status IN ('active', 'locked')
      FOR UPDATE OF o`,
    [buyerId, offerId],
  );
  return rows[0] ?? null;
};

// FR-41c, FR-41e: once the buyer starts a chat the farmer can no longer edit or withdraw it.
export const lockOfferForChat = async (client, offerId) => {
  await client.query(
    `UPDATE demand_offers
        SET status = 'locked', locked_at = now()
      WHERE id = $1 AND status = 'active'`,
    [offerId],
  );
};
