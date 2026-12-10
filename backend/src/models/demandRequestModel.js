// FR-41a, FR-41b, FR-41g. A request is open while its status says so and its required-by date has
// not passed in Dhaka: the expiry job may be behind, so every reader checks the date too.
const IS_OPEN = `d.status = 'open' AND d.required_by >= dhaka_today()`;

// A request of a suspended or former buyer cannot lead to an order, so farmers do not see it.
const BUYER_CAN_TRADE = `EXISTS (SELECT 1 FROM users bu
                  WHERE bu.id = d.buyer_id AND bu.account_status = 'active' AND bu.role = 'buyer')`;

// Business name and type only: no contact person, number or address (FR-41b, FR-1f).
const COLUMNS = `d.id, d.crop_id, c.name_bn AS crop_name_bn, c.name_en AS crop_name_en,
         d.quantity, d.unit_id, un.code AS unit_code, un.name_bn AS unit_name_bn,
         un.name_en AS unit_name_en, d.district_id, ds.name_bn AS district_name_bn,
         ds.name_en AS district_name_en, d.upazila_id, uz.name_bn AS upazila_name_bn,
         uz.name_en AS upazila_name_en, d.required_by, d.max_price_per_unit, d.notes, d.status,
         d.closed_at, d.created_at, d.updated_at,
         json_build_object('id', d.buyer_id, 'business_name', bp.business_name,
                           'business_type', bp.business_type) AS buyer`;

const JOINS = `FROM demand_requests d
       JOIN crops c           ON c.id = d.crop_id
       JOIN units un          ON un.id = d.unit_id
       JOIN districts ds      ON ds.id = d.district_id
       LEFT JOIN upazilas uz  ON uz.id = d.upazila_id
       JOIN buyer_profiles bp ON bp.user_id = d.buyer_id`;

// Returns null when the required-by date is before today in Dhaka (FR-41a).
export const insertDemandRequest = async (client, buyerId, request) => {
  const { rows } = await client.query(
    `INSERT INTO demand_requests (buyer_id, crop_id, quantity, unit_id, district_id, upazila_id,
                                  required_by, max_price_per_unit, notes)
     SELECT $1::uuid, $2::int, $3::numeric, $4::int, $5::smallint, $6::int, $7::date,
            $8::numeric, $9::text
      WHERE $7::date >= dhaka_today()
     RETURNING id`,
    [
      buyerId,
      request.cropId,
      request.quantity,
      request.unitId,
      request.districtId,
      request.upazilaId,
      request.requiredBy,
      request.maxPricePerUnit,
      request.notes,
    ],
  );
  return rows[0]?.id ?? null;
};

// $1 district, $2 crop.
const OPEN_FILTER = `${IS_OPEN} AND ${BUYER_CAN_TRADE}
        AND ($1::smallint IS NULL OR d.district_id = $1)
        AND ($2::integer IS NULL OR d.crop_id = $2)`;

export const countOpenDemandRequests = async (client, { districtId, cropId }) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM demand_requests d WHERE ${OPEN_FILTER}`,
    [districtId, cropId],
  );
  return rows[0].total;
};

export const findOpenDemandRequests = async (client, { districtId, cropId }, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}
       ${JOINS}
      WHERE ${OPEN_FILTER}
      ORDER BY d.created_at DESC, d.id
      LIMIT $3 OFFSET $4`,
    [districtId, cropId, limit, offset],
  );
  return rows;
};

export const countBuyerDemandRequests = async (client, buyerId) => {
  const { rows } = await client.query(
    'SELECT count(*)::int AS total FROM demand_requests WHERE buyer_id = $1',
    [buyerId],
  );
  return rows[0].total;
};

// FR-35b, FR-41d. offer_count is the offers the buyer can still act on.
export const findBuyerDemandRequests = async (client, buyerId, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS},
            (SELECT count(*)::int FROM demand_offers o
              WHERE o.demand_id = d.id AND o.status IN ('active', 'locked')) AS offer_count
       ${JOINS}
      WHERE d.buyer_id = $1
      ORDER BY d.created_at DESC, d.id
      LIMIT $2 OFFSET $3`,
    [buyerId, limit, offset],
  );
  return rows;
};

// $1 is the user asking. The buyer sees their own request whatever its status. A verified farmer
// sees an open one, and keeps seeing one they offered on unless an administrator removed it.
export const findVisibleDemandRequest = async (client, userId, demandId) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}
       ${JOINS}
      WHERE d.id = $2
        AND (d.buyer_id = $1
             OR (EXISTS (SELECT 1 FROM users fu
                           JOIN farmer_profiles fp ON fp.user_id = fu.id
                          WHERE fu.id = $1 AND fu.role = 'farmer')
                 AND d.status <> 'removed'
                 AND ((${IS_OPEN} AND ${BUYER_CAN_TRADE})
                      OR EXISTS (SELECT 1 FROM demand_offers o
                                  WHERE o.demand_id = d.id AND o.farmer_id = $1))))`,
    [userId, demandId],
  );
  return rows[0] ?? null;
};

// FR-41g. Conditional, so a request that expired or was removed meanwhile is not turned into a
// closed one. It waits for offers being written, which hold the row FOR SHARE.
export const closeDemandRequest = async (client, buyerId, demandId) => {
  const { rowCount } = await client.query(
    `UPDATE demand_requests
        SET status = 'closed', closed_at = now()
      WHERE id = $2 AND buyer_id = $1 AND status = 'open'`,
    [buyerId, demandId],
  );
  return rowCount > 0;
};

export const buyerOwnsDemandRequest = async (client, buyerId, demandId) => {
  const { rowCount } = await client.query(
    'SELECT 1 FROM demand_requests WHERE id = $2 AND buyer_id = $1',
    [buyerId, demandId],
  );
  return rowCount > 0;
};

// For a farmer writing an offer. FOR SHARE: other offers go on, but the request cannot be closed,
// expired or removed until this transaction ends.
export const lockDemandRequestForOffer = async (client, demandId) => {
  const { rows } = await client.query(
    `SELECT d.id, d.buyer_id, d.crop_id, d.status, (${IS_OPEN}) AS is_open,
            ${BUYER_CAN_TRADE} AS buyer_can_trade
       FROM demand_requests d
      WHERE d.id = $1
        FOR SHARE OF d`,
    [demandId],
  );
  return rows[0] ?? null;
};

// FR-41i: staff, by id. Locked before its offers, the same order offer writes use.
export const lockDemandRequestForStaff = async (client, demandId) => {
  const { rows } = await client.query(
    'SELECT id, buyer_id, status FROM demand_requests WHERE id = $1 FOR UPDATE',
    [demandId],
  );
  return rows[0] ?? null;
};

export const removeDemandRequest = async (client, demandId, staffId) => {
  await client.query(
    `UPDATE demand_requests SET status = 'removed', removed_by = $2 WHERE id = $1`,
    [demandId, staffId],
  );
};

export const findDemandRequestForStaff = async (client, demandId) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}, d.removed_by ${JOINS} WHERE d.id = $1`,
    [demandId],
  );
  return rows[0] ?? null;
};

// FR-41g, SCHEMA_PLAN §5. A job has no user: rows are chosen by their own date. Locked rows are
// skipped and picked up next run; expired rows no longer match.
export const expireDueDemandRequests = async (client, batchSize) => {
  const { rowCount } = await client.query(
    `UPDATE demand_requests
        SET status = 'expired'
      WHERE id IN (SELECT id
                     FROM demand_requests
                    WHERE status = 'open' AND required_by < dhaka_today()
                    ORDER BY required_by, id
                    LIMIT $1
                      FOR UPDATE SKIP LOCKED)`,
    [batchSize],
  );
  return rowCount;
};
