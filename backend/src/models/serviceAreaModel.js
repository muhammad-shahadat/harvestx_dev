// FR-26a: where pickup and delivery are offered. A row with no upazila covers its whole district.
// Staff data, so there is no owner filter.

const SELECT_AREA = `
  SELECT sa.id, sa.district_id, d.name_bn AS district_name_bn, d.name_en AS district_name_en,
         sa.upazila_id, u.name_bn AS upazila_name_bn, u.name_en AS upazila_name_en,
         sa.supports_pickup, sa.supports_delivery, sa.is_active, sa.created_at, sa.updated_at
    FROM service_areas sa
    JOIN districts d     ON d.id = sa.district_id
    LEFT JOIN upazilas u ON u.id = sa.upazila_id`;

const FILTER = `($1::smallint IS NULL OR sa.district_id = $1)
        AND ($2::boolean IS NULL OR sa.is_active = $2)`;

export const countServiceAreas = async (client, { districtId, isActive }) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM service_areas sa WHERE ${FILTER}`,
    [districtId, isActive],
  );
  return rows[0].total;
};

export const findServiceAreas = async (client, { districtId, isActive }, { limit, offset }) => {
  const { rows } = await client.query(
    `${SELECT_AREA}
      WHERE ${FILTER}
      ORDER BY sa.district_id, sa.upazila_id NULLS FIRST, sa.id
      LIMIT $3 OFFSET $4`,
    [districtId, isActive, limit, offset],
  );
  return rows;
};

export const findServiceAreaById = async (client, id) => {
  const { rows } = await client.query(`${SELECT_AREA} WHERE sa.id = $1`, [id]);
  return rows[0] ?? null;
};

export const lockServiceAreaById = async (client, id) => {
  const { rows } = await client.query(
    `SELECT id, supports_pickup, supports_delivery, is_active
       FROM service_areas
      WHERE id = $1
        FOR UPDATE`,
    [id],
  );
  return rows[0] ?? null;
};

// The unique key (district, upazila) decides between parallel creates: the loser gets null.
export const insertServiceArea = async (client, area) => {
  const { rows } = await client.query(
    `INSERT INTO service_areas (district_id, upazila_id, supports_pickup, supports_delivery,
                                is_active)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [
      area.district_id,
      area.upazila_id,
      area.supports_pickup,
      area.supports_delivery,
      area.is_active,
    ],
  );
  return rows[0]?.id ?? null;
};

// Column names come from this list, never from the request. The place itself never changes: a
// different place is a new row.
export const SERVICE_AREA_FIELDS = ['supports_pickup', 'supports_delivery', 'is_active'];

export const updateServiceArea = async (client, id, changes) => {
  const columns = SERVICE_AREA_FIELDS.filter((column) => changes[column] !== undefined);
  const assignments = columns.map((column, index) => `${column} = $${index + 2}`);
  await client.query(`UPDATE service_areas SET ${assignments.join(', ')} WHERE id = $1`, [
    id,
    ...columns.map((column) => changes[column]),
  ]);
};
