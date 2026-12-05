// FR-26b: supported district-to-district routes. Staff data, so there is no owner filter.

const SELECT_ROUTE = `
  SELECT r.id, r.origin_district_id, o.name_bn AS origin_district_name_bn,
         o.name_en AS origin_district_name_en, r.destination_district_id,
         d.name_bn AS destination_district_name_bn, d.name_en AS destination_district_name_en,
         r.is_active, r.base_fee, r.created_at, r.updated_at
    FROM delivery_routes r
    JOIN districts o ON o.id = r.origin_district_id
    JOIN districts d ON d.id = r.destination_district_id`;

const FILTER = `($1::smallint IS NULL OR r.origin_district_id = $1)
        AND ($2::smallint IS NULL OR r.destination_district_id = $2)
        AND ($3::boolean IS NULL OR r.is_active = $3)`;

const filterValues = ({ originDistrictId, destinationDistrictId, isActive }) => [
  originDistrictId,
  destinationDistrictId,
  isActive,
];

export const countDeliveryRoutes = async (client, filter) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM delivery_routes r WHERE ${FILTER}`,
    filterValues(filter),
  );
  return rows[0].total;
};

export const findDeliveryRoutes = async (client, filter, { limit, offset }) => {
  const { rows } = await client.query(
    `${SELECT_ROUTE}
      WHERE ${FILTER}
      ORDER BY r.origin_district_id, r.destination_district_id, r.id
      LIMIT $4 OFFSET $5`,
    [...filterValues(filter), limit, offset],
  );
  return rows;
};

export const findDeliveryRouteById = async (client, id) => {
  const { rows } = await client.query(`${SELECT_ROUTE} WHERE r.id = $1`, [id]);
  return rows[0] ?? null;
};

export const lockDeliveryRouteById = async (client, id) => {
  const { rows } = await client.query(
    'SELECT id, is_active, base_fee FROM delivery_routes WHERE id = $1 FOR UPDATE',
    [id],
  );
  return rows[0] ?? null;
};

// The unique key (origin, destination) decides between parallel creates: the loser gets null.
export const insertDeliveryRoute = async (client, route) => {
  const { rows } = await client.query(
    `INSERT INTO delivery_routes (origin_district_id, destination_district_id, is_active, base_fee)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [route.origin_district_id, route.destination_district_id, route.is_active, route.base_fee],
  );
  return rows[0]?.id ?? null;
};

// Column names come from this list, never from the request.
export const DELIVERY_ROUTE_FIELDS = ['is_active', 'base_fee'];

export const updateDeliveryRoute = async (client, id, changes) => {
  const columns = DELIVERY_ROUTE_FIELDS.filter((column) => changes[column] !== undefined);
  const assignments = columns.map((column, index) => `${column} = $${index + 2}`);
  await client.query(`UPDATE delivery_routes SET ${assignments.join(', ')} WHERE id = $1`, [
    id,
    ...columns.map((column) => changes[column]),
  ]);
};

// FR-26a, FR-26b in one statement. For each end the most specific service-area row decides: an
// upazila row overrides its district row, so one upazila of a covered district can be switched
// off. No row at all means not covered.
const COVERED = (districtParam, upazilaParam, flag) => `coalesce(
           (SELECT sa.is_active AND sa.${flag}
              FROM service_areas sa
             WHERE sa.district_id = ${districtParam}
               AND (sa.upazila_id = ${upazilaParam} OR sa.upazila_id IS NULL)
             ORDER BY sa.upazila_id NULLS LAST
             LIMIT 1),
           false)`;

export const findRouteSupport = async (client, { origin, destination }) => {
  const { rows } = await client.query(
    `SELECT ${COVERED('$1::smallint', '$2::integer', 'supports_pickup')} AS pickup_covered,
            ${COVERED('$3::smallint', '$4::integer', 'supports_delivery')} AS delivery_covered,
            coalesce(r.is_active, false) AS route_active,
            CASE WHEN r.is_active THEN r.base_fee END AS base_fee
       FROM (SELECT 1) one
       LEFT JOIN delivery_routes r
         ON r.origin_district_id = $1::smallint AND r.destination_district_id = $3::smallint`,
    [origin.district_id, origin.upazila_id, destination.district_id, destination.upazila_id],
  );
  return rows[0];
};
