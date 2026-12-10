// FR-13. A conversation belongs to its buyer and its farmer and to nobody else (FR-40g): every
// query for a user takes that user's id and matches it against one of the two columns.

// $1 is always the user asking. Only public profile columns of the other party (FR-1f).
const PARTY_COLUMNS = `c.id, c.listing_id, c.offer_id, c.created_at, c.last_message_at,
         CASE WHEN c.buyer_id = $1 THEN 'buyer' ELSE 'farmer' END AS my_role,
         CASE WHEN c.buyer_id = $1 THEN c.buyer_last_read_at ELSE c.farmer_last_read_at END
           AS my_last_read_at,
         cr.id AS crop_id, cr.name_bn AS crop_name_bn, cr.name_en AS crop_name_en,
         json_build_object('id', p.id, 'full_name', p.full_name, 'role', p.role,
                           'is_verified_farmer', p.is_verified_farmer,
                           'business_name', p.business_name, 'business_type', p.business_type)
           AS counterpart,
         (SELECT count(*)::int
            FROM messages m
           WHERE m.conversation_id = c.id
             AND m.sender_id <> $1
             AND m.created_at > coalesce(
                   CASE WHEN c.buyer_id = $1 THEN c.buyer_last_read_at ELSE c.farmer_last_read_at END,
                   '-infinity')) AS unread_count`;

const PARTY_JOINS = `FROM conversations c
       LEFT JOIN listings l         ON l.id = c.listing_id
       LEFT JOIN demand_offers o    ON o.id = c.offer_id
       LEFT JOIN demand_requests dr ON dr.id = o.demand_id
       JOIN crops cr                ON cr.id = coalesce(l.crop_id, dr.crop_id)
       JOIN user_public_profiles p
         ON p.id = CASE WHEN c.buyer_id = $1 THEN c.farmer_id ELSE c.buyer_id END`;

const IS_PARTY = '(c.buyer_id = $1 OR c.farmer_id = $1)';

export const countConversations = async (client, userId) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM conversations c WHERE ${IS_PARTY}`,
    [userId],
  );
  return rows[0].total;
};

export const findConversations = async (client, userId, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${PARTY_COLUMNS}
       ${PARTY_JOINS}
      WHERE ${IS_PARTY}
      ORDER BY coalesce(c.last_message_at, c.created_at) DESC, c.id DESC
      LIMIT $2 OFFSET $3`,
    [userId, limit, offset],
  );
  return rows;
};

// The detail adds what the thread is about and whether either side has blocked the other.
export const findConversationById = async (client, userId, conversationId) => {
  const { rows } = await client.query(
    `SELECT ${PARTY_COLUMNS},
            CASE WHEN l.id IS NULL THEN NULL ELSE json_build_object(
              'id', l.id, 'status', l.status,
              'is_live', EXISTS (SELECT 1 FROM live_listings ll WHERE ll.id = l.id)) END AS listing,
            CASE WHEN o.id IS NULL THEN NULL ELSE json_build_object(
              'id', o.id, 'demand_id', o.demand_id, 'status', o.status,
              'quantity', o.quantity::text, 'unit_id', o.unit_id, 'unit_code', ou.code,
              'price_per_unit', o.price_per_unit::text, 'available_on', o.available_on,
              'listing_id', o.listing_id) END AS offer,
            EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_id = $1 AND b.blocked_id = p.id)
              AS blocked_by_me,
            EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_id = p.id AND b.blocked_id = $1)
              AS blocked_me
       ${PARTY_JOINS}
       LEFT JOIN units ou ON ou.id = o.unit_id
      WHERE c.id = $2 AND ${IS_PARTY}`,
    [userId, conversationId],
  );
  return rows[0] ?? null;
};

// The buyer's existing thread for a listing or an offer; one of the two ids is null.
export const findBuyerConversation = async (client, buyerId, { listingId, offerId }) => {
  const { rows } = await client.query(
    `SELECT id
       FROM conversations
      WHERE buyer_id = $1
        AND (listing_id = $2 OR offer_id = $3)`,
    [buyerId, listingId, offerId],
  );
  return rows[0] ?? null;
};

// Two parallel starts both pass the lookup above; the unique keys let only one insert win, and
// the other gets null and reads the winner's row.
export const insertConversation = async (client, { buyerId, farmerId, listingId, offerId }) => {
  const { rows } = await client.query(
    `INSERT INTO conversations (buyer_id, farmer_id, listing_id, offer_id)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [buyerId, farmerId, listingId, offerId],
  );
  return rows[0] ?? null;
};

// Sending a message holds this lock until COMMIT, so a block made at the same time is either
// committed before the block check or waits for the message (see lockConversationsBetween).
export const lockConversationForParty = async (client, userId, conversationId) => {
  const { rows } = await client.query(
    `SELECT id, buyer_id, farmer_id, buyer_last_read_at, farmer_last_read_at
       FROM conversations c
      WHERE c.id = $2 AND ${IS_PARTY}
      FOR UPDATE`,
    [userId, conversationId],
  );
  return rows[0] ?? null;
};

// Locked in id order, so two blocks between the same pair cannot deadlock.
export const lockConversationsBetween = async (client, userId, otherId) => {
  await client.query(
    `SELECT id
       FROM conversations
      WHERE (buyer_id = $1 AND farmer_id = $2) OR (buyer_id = $2 AND farmer_id = $1)
      ORDER BY id
      FOR UPDATE`,
    [userId, otherId],
  );
};

// The sender has read everything up to their own message. now() is the transaction's start, the
// same instant the message row got, so no precision is lost on the way through JavaScript.
export const recordMessageSent = async (client, conversationId, senderId) => {
  await client.query(
    `UPDATE conversations
        SET last_message_at = now(),
            buyer_last_read_at  = CASE WHEN buyer_id  = $2 THEN now() ELSE buyer_last_read_at END,
            farmer_last_read_at = CASE WHEN farmer_id = $2 THEN now() ELSE farmer_last_read_at END
      WHERE id = $1`,
    [conversationId, senderId],
  );
};

// FR-13d. Only the caller's own read marker moves.
export const markConversationRead = async (client, userId, conversationId) => {
  const { rows } = await client.query(
    `UPDATE conversations c
        SET buyer_last_read_at  = CASE WHEN c.buyer_id  = $1 THEN now() ELSE c.buyer_last_read_at END,
            farmer_last_read_at = CASE WHEN c.farmer_id = $1 THEN now() ELSE c.farmer_last_read_at END
      WHERE c.id = $2 AND ${IS_PARTY}
      RETURNING c.id,
                CASE WHEN c.buyer_id = $1 THEN c.buyer_last_read_at ELSE c.farmer_last_read_at END
                  AS my_last_read_at`,
    [userId, conversationId],
  );
  return rows[0] ?? null;
};

// Staff only, after the route's permission check (FR-13f). Returns the participants' public
// profiles, never their contact details.
export const findConversationForStaff = async (client, conversationId) => {
  const { rows } = await client.query(
    `SELECT c.id, c.listing_id, c.offer_id, c.created_at, c.last_message_at,
            json_build_object('id', b.id, 'full_name', b.full_name, 'business_name', b.business_name)
              AS buyer,
            json_build_object('id', f.id, 'full_name', f.full_name) AS farmer
       FROM conversations c
       JOIN user_public_profiles b ON b.id = c.buyer_id
       JOIN user_public_profiles f ON f.id = c.farmer_id
      WHERE c.id = $1`,
    [conversationId],
  );
  return rows[0] ?? null;
};
