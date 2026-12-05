import { query } from './auth.js';
import { as } from './data.js';
import { POLICY_KINDS } from '../../src/config/orders.js';

// The real policy texts are not published yet (API_PLAN §17, step 12), so tests publish their
// own version of each kind and delete it afterwards. Orders keep only the version number, with
// no foreign key, so the rows can go.
export const publishTestPolicies = async (cleanup) => {
  const rows = [];
  for (const kind of POLICY_KINDS) {
    const [row] = await query(
      `INSERT INTO policy_documents (kind, version, body_bn, body_en)
       SELECT $1::text, coalesce(max(version), 0) + 1, $2, $3
         FROM policy_documents
        WHERE kind = $1::text
       RETURNING id, kind, version, body_bn, body_en`,
      [kind, `test_${kind} নীতি`, `test_${kind} policy`],
    );
    cleanup.track('policy_documents', 'id', row.id);
    rows.push(row);
  }
  return Object.fromEntries(rows.map((row) => [row.kind, row]));
};

export const hasPublishedPolicies = async () => {
  const [row] = await query(
    'SELECT count(DISTINCT kind)::int AS kinds FROM policy_documents WHERE kind = ANY($1::text[])',
    [POLICY_KINDS],
  );
  return row.kinds > 0;
};

// Two different districts with no route and no service area touching either yet, so a test owns
// every coverage row it relies on.
export const freeDistrictPair = async () => {
  const [row] = await query(
    `SELECT o.id AS origin, d.id AS destination
       FROM districts o
       JOIN districts d ON d.id <> o.id
      WHERE NOT EXISTS (SELECT 1 FROM delivery_routes r
                         WHERE r.origin_district_id IN (o.id, d.id)
                            OR r.destination_district_id IN (o.id, d.id))
        AND NOT EXISTS (SELECT 1 FROM service_areas sa WHERE sa.district_id IN (o.id, d.id))
      ORDER BY o.id DESC, d.id DESC
      LIMIT 1`,
  );
  return row;
};

// Upazila rows override any district row (deliveryRouteModel.findRouteSupport), so a test controls
// coverage of its own upazilas whatever else is on the shared database.
export const setServiceArea = async (cleanup, upazila, flags = {}) => {
  const [row] = await query(
    `INSERT INTO service_areas (district_id, upazila_id, supports_pickup, supports_delivery,
                                is_active)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (district_id, upazila_id) DO UPDATE
        SET supports_pickup = EXCLUDED.supports_pickup,
            supports_delivery = EXCLUDED.supports_delivery,
            is_active = EXCLUDED.is_active
     RETURNING id`,
    [
      upazila.district_id,
      upazila.id,
      flags.supports_pickup ?? true,
      flags.supports_delivery ?? true,
      flags.is_active ?? true,
    ],
  );
  cleanup.track('service_areas', 'id', row.id);
  return row.id;
};

export const setRoute = async (cleanup, originDistrictId, destinationDistrictId, options = {}) => {
  const [row] = await query(
    `INSERT INTO delivery_routes (origin_district_id, destination_district_id, is_active, base_fee)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (origin_district_id, destination_district_id) DO UPDATE
        SET is_active = EXCLUDED.is_active, base_fee = EXCLUDED.base_fee
     RETURNING id`,
    [originDistrictId, destinationDistrictId, options.is_active ?? true, options.base_fee ?? null],
  );
  cleanup.track('delivery_routes', 'id', row.id);
  return row.id;
};

export const coverRoute = async (cleanup, origin, destination, options = {}) => {
  await setServiceArea(cleanup, origin);
  await setServiceArea(cleanup, destination);
  return setRoute(cleanup, origin.district_id, destination.district_id, options);
};

export const addressOf = async (userId) => {
  const [row] = await query(
    'SELECT id FROM addresses WHERE user_id = $1 AND archived_at IS NULL ORDER BY created_at LIMIT 1',
    [userId],
  );
  return row.id;
};

export const orderBody = (listingId, addressId, overrides = {}) => ({
  listing_id: listingId,
  quantity: '20',
  address_id: addressId,
  requested_delivery_date: '2027-02-01',
  ...overrides,
});

export const placeOrder = async (buyer, body) => {
  const res = await as(buyer, 'post', '/orders').send(body);
  if (res.status !== 201) {
    throw new Error(`Order was not placed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.payload;
};

export const orderCount = async (buyerId) => {
  const [row] = await query('SELECT count(*)::int AS total FROM orders WHERE buyer_id = $1', [
    buyerId,
  ]);
  return row.total;
};
