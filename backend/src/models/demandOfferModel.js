// FR-41c to FR-41f. An offer belongs to its farmer and to the buyer of its request, and to nobody
// else: every party query takes the asking user's id and matches it against one of the two.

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

// FR-41c, FR-41e: once the buyer starts a chat or an order the farmer can no longer edit or
// withdraw it. A later chat or order keeps the first locked_at.
export const markOfferLocked = async (client, offerId) => {
  await client.query(
    `UPDATE demand_offers
        SET status = 'locked', locked_at = now()
      WHERE id = $1 AND status = 'active'`,
    [offerId],
  );
};

// Same visibility as lockOfferForBuyer, without the lock: reading changes nothing.
export const findOfferForBuyer = async (client, buyerId, offerId) => {
  const { rows } = await client.query(
    `SELECT o.id, o.demand_id, o.farmer_id, o.listing_id, o.quantity, o.unit_id,
            ou.code AS unit_code, o.price_per_unit, o.available_on
       FROM demand_offers o
       JOIN demand_requests d ON d.id = o.demand_id
       JOIN units ou          ON ou.id = o.unit_id
      WHERE o.id = $2
        AND d.buyer_id = $1
        AND d.status <> 'removed'
        AND o.status IN ('active', 'locked')`,
    [buyerId, offerId],
  );
  return rows[0] ?? null;
};

// Decision 12: the offer restated in another unit, through kg, computed in SQL. A result that
// rounds to nothing or does not fit the order columns is null, and the buyer types it instead.
export const convertOfferToUnit = async (client, buyerId, offerId, unitId, limits) => {
  const { rows } = await client.query(
    `SELECT CASE WHEN c.quantity > 0 AND c.quantity <= $4::numeric THEN c.quantity END AS quantity,
            CASE WHEN c.price > 0 AND c.price <= $5::numeric THEN c.price END AS price_per_unit
       FROM demand_offers o
       JOIN demand_requests d ON d.id = o.demand_id
       JOIN units ofu         ON ofu.id = o.unit_id
       JOIN units tu          ON tu.id = $3
      CROSS JOIN LATERAL (
              SELECT round(o.quantity * ofu.kg_equivalent / tu.kg_equivalent, 3) AS quantity,
                     round(o.price_per_unit * tu.kg_equivalent / ofu.kg_equivalent, 2) AS price
            ) c
      WHERE o.id = $2 AND d.buyer_id = $1`,
    [buyerId, offerId, unitId, limits.maxQuantity, limits.maxPrice],
  );
  return rows[0] ?? null;
};

const COLUMNS = `o.id, o.demand_id, o.farmer_id, o.quantity, o.unit_id, ou.code AS unit_code,
         ou.name_bn AS unit_name_bn, ou.name_en AS unit_name_en, o.price_per_unit, o.available_on,
         o.listing_id, o.note, o.status, o.locked_at, o.created_at, o.updated_at`;

// Public profile columns only (FR-1f).
const FARMER = `json_build_object('id', fp.id, 'full_name', fp.full_name,
           'is_verified_farmer', fp.is_verified_farmer AND fp.role = 'farmer',
           'district_id', fp.farmer_district_id, 'upazila_id', fp.farmer_upazila_id) AS farmer`;

const LISTING = `CASE WHEN l.id IS NULL THEN NULL ELSE json_build_object(
           'id', l.id, 'status', l.status,
           'is_live', EXISTS (SELECT 1 FROM live_listings ll WHERE ll.id = l.id)) END AS listing`;

const DEMAND = `json_build_object(
           'id', d.id, 'status', d.status, 'crop_id', d.crop_id, 'crop_name_bn', c.name_bn,
           'crop_name_en', c.name_en, 'quantity', d.quantity::text, 'unit_code', du.code,
           'district_id', d.district_id, 'upazila_id', d.upazila_id,
           'required_by', d.required_by, 'max_price_per_unit', d.max_price_per_unit::text,
           'buyer', json_build_object('id', d.buyer_id, 'business_name', bp.business_name,
                                      'business_type', bp.business_type)) AS demand`;

const JOINS = `FROM demand_offers o
       JOIN demand_requests d       ON d.id = o.demand_id
       JOIN units ou                ON ou.id = o.unit_id
       JOIN crops c                 ON c.id = d.crop_id
       JOIN units du                ON du.id = d.unit_id
       JOIN buyer_profiles bp       ON bp.user_id = d.buyer_id
       JOIN user_public_profiles fp ON fp.id = o.farmer_id
       LEFT JOIN listings l         ON l.id = o.listing_id`;

// FR-41d: an offer an administrator removed is no longer shown to the buyer.
const BUYER_FILTER = `o.demand_id = $2 AND d.buyer_id = $1 AND o.status <> 'removed'`;

export const countOffersOnRequest = async (client, buyerId, demandId) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total
       FROM demand_offers o
       JOIN demand_requests d ON d.id = o.demand_id
      WHERE ${BUYER_FILTER}`,
    [buyerId, demandId],
  );
  return rows[0].total;
};

export const findOffersOnRequest = async (client, buyerId, demandId, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}, ${FARMER}, ${LISTING}
       ${JOINS}
      WHERE ${BUYER_FILTER}
      ORDER BY o.created_at DESC, o.id
      LIMIT $3 OFFSET $4`,
    [buyerId, demandId, limit, offset],
  );
  return rows;
};

export const countFarmerOffers = async (client, farmerId) => {
  const { rows } = await client.query(
    'SELECT count(*)::int AS total FROM demand_offers WHERE farmer_id = $1',
    [farmerId],
  );
  return rows[0].total;
};

export const findFarmerOffers = async (client, farmerId, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}, ${LISTING}, ${DEMAND}
       ${JOINS}
      WHERE o.farmer_id = $1
      ORDER BY o.created_at DESC, o.id
      LIMIT $2 OFFSET $3`,
    [farmerId, limit, offset],
  );
  return rows;
};

// FR-41f.
export const findOfferForParty = async (client, userId, offerId) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}, ${FARMER}, ${LISTING}, ${DEMAND},
            CASE WHEN o.farmer_id = $1 THEN 'farmer' ELSE 'buyer' END AS my_role
       ${JOINS}
      WHERE o.id = $2
        AND (o.farmer_id = $1 OR (d.buyer_id = $1 AND o.status <> 'removed'))`,
    [userId, offerId],
  );
  return rows[0] ?? null;
};

// FR-41c. The partial unique index allows one live offer per farmer per request; of two parallel
// inserts one gets nothing back.
export const insertOffer = async (client, farmerId, demandId, offer) => {
  const { rows } = await client.query(
    `INSERT INTO demand_offers (demand_id, farmer_id, quantity, unit_id, price_per_unit,
                                available_on, listing_id, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (demand_id, farmer_id) WHERE status IN ('active', 'locked') DO NOTHING
     RETURNING id`,
    [
      demandId,
      farmerId,
      offer.quantity,
      offer.unitId,
      offer.pricePerUnit,
      offer.availableOn,
      offer.listingId,
      offer.note,
    ],
  );
  return rows[0]?.id ?? null;
};

export const findFarmerOfferDemandId = async (client, farmerId, offerId) => {
  const { rows } = await client.query(
    'SELECT demand_id FROM demand_offers WHERE id = $2 AND farmer_id = $1',
    [farmerId, offerId],
  );
  return rows[0]?.demand_id ?? null;
};

export const lockOfferForFarmer = async (client, farmerId, offerId) => {
  const { rows } = await client.query(
    `SELECT id, demand_id, status, listing_id
       FROM demand_offers
      WHERE id = $2 AND farmer_id = $1
        FOR UPDATE`,
    [farmerId, offerId],
  );
  return rows[0] ?? null;
};

// Only these columns can be changed; the names never come from the request.
const EDITABLE = {
  quantity: 'quantity',
  unitId: 'unit_id',
  pricePerUnit: 'price_per_unit',
  availableOn: 'available_on',
  listingId: 'listing_id',
  note: 'note',
};

// Call with the offer locked by lockOfferForFarmer. A key left undefined keeps its value; null
// clears it.
export const updateOffer = async (client, farmerId, offerId, changes) => {
  const keys = Object.keys(EDITABLE).filter((key) => changes[key] !== undefined);
  const sets = keys.map((key, index) => `${EDITABLE[key]} = $${index + 3}`);
  await client.query(
    `UPDATE demand_offers SET ${sets.join(', ')} WHERE id = $2 AND farmer_id = $1`,
    [farmerId, offerId, ...keys.map((key) => changes[key])],
  );
};

export const isDateNotPast = async (client, date) => {
  const { rows } = await client.query('SELECT $1::date >= dhaka_today() AS ok', [date]);
  return rows[0].ok;
};

// FR-41c. Conditional: a buyer who started a chat or order first has locked it.
export const withdrawOffer = async (client, farmerId, offerId) => {
  const { rows } = await client.query(
    `UPDATE demand_offers o
        SET status = 'withdrawn'
       FROM demand_requests d
      WHERE o.id = $2 AND o.farmer_id = $1 AND o.status = 'active' AND d.id = o.demand_id
      RETURNING o.demand_id, d.buyer_id`,
    [farmerId, offerId],
  );
  return rows[0] ?? null;
};

// FR-41i: staff, by id.
export const lockOfferForStaff = async (client, offerId) => {
  const { rows } = await client.query(
    'SELECT id, demand_id, farmer_id, status FROM demand_offers WHERE id = $1 FOR UPDATE',
    [offerId],
  );
  return rows[0] ?? null;
};

export const removeOffer = async (client, offerId) => {
  await client.query(`UPDATE demand_offers SET status = 'removed' WHERE id = $1`, [offerId]);
};

// Removing a request takes its live offers with it. Withdrawn ones are already out of use.
export const removeLiveOffersOnRequest = async (client, demandId) => {
  const { rows } = await client.query(
    `UPDATE demand_offers
        SET status = 'removed'
      WHERE demand_id = $1 AND status IN ('active', 'locked')
      RETURNING id, farmer_id`,
    [demandId],
  );
  return rows;
};

export const findOfferForStaff = async (client, offerId) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}, ${FARMER}, ${LISTING}, ${DEMAND} ${JOINS} WHERE o.id = $1`,
    [offerId],
  );
  return rows[0] ?? null;
};
