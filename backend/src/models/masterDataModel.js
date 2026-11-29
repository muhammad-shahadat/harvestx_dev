export const findDistricts = async (client) => {
  const { rows } = await client.query(
    `SELECT id, name_bn, name_en, division_name_en
       FROM districts
      ORDER BY name_en, id`,
  );
  return rows;
};

export const districtExists = async (client, districtId) => {
  const { rowCount } = await client.query('SELECT 1 FROM districts WHERE id = $1', [districtId]);
  return rowCount > 0;
};

export const findUpazilasByDistrict = async (client, districtId) => {
  const { rows } = await client.query(
    `SELECT id, district_id, name_bn, name_en
       FROM upazilas
      WHERE district_id = $1
      ORDER BY name_en, id`,
    [districtId],
  );
  return rows;
};

export const upazilaBelongsToDistrict = async (client, upazilaId, districtId) => {
  const { rowCount } = await client.query(
    'SELECT 1 FROM upazilas WHERE id = $1 AND district_id = $2',
    [upazilaId, districtId],
  );
  return rowCount > 0;
};

export const countCrops = async (client, { includeInactive }) => {
  const { rows } = await client.query(
    'SELECT count(*)::int AS total FROM crops WHERE is_active OR $1::boolean',
    [includeInactive],
  );
  return rows[0].total;
};

export const findCrops = async (client, { includeInactive, limit, offset }) => {
  const { rows } = await client.query(
    `SELECT c.id, c.name_bn, c.name_en, c.is_active,
            coalesce(
              (SELECT json_agg(json_build_object('id', a.id, 'alias', a.alias, 'lang', a.lang)
                               ORDER BY a.id)
                 FROM crop_aliases a
                WHERE a.crop_id = c.id),
              '[]'::json
            ) AS aliases
       FROM crops c
      WHERE c.is_active OR $1::boolean
      ORDER BY c.name_en, c.id
      LIMIT $2 OFFSET $3`,
    [includeInactive, limit, offset],
  );
  return rows;
};

export const countUnits = async (client, { includeInactive }) => {
  const { rows } = await client.query(
    'SELECT count(*)::int AS total FROM units WHERE is_active OR $1::boolean',
    [includeInactive],
  );
  return rows[0].total;
};

export const findUnits = async (client, { includeInactive, limit, offset }) => {
  const { rows } = await client.query(
    `SELECT id, code, name_bn, name_en, kg_equivalent, is_active
       FROM units
      WHERE is_active OR $1::boolean
      ORDER BY kg_equivalent, id
      LIMIT $2 OFFSET $3`,
    [includeInactive, limit, offset],
  );
  return rows;
};

export const countMarkets = async (client, { includeInactive, districtId }) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total
       FROM markets
      WHERE (is_active OR $1::boolean)
        AND ($2::smallint IS NULL OR district_id = $2)`,
    [includeInactive, districtId],
  );
  return rows[0].total;
};

export const findMarkets = async (client, { includeInactive, districtId, limit, offset }) => {
  const { rows } = await client.query(
    `SELECT id, name_bn, name_en, district_id, upazila_id, is_dhaka_reference, is_active
       FROM markets
      WHERE (is_active OR $1::boolean)
        AND ($2::smallint IS NULL OR district_id = $2)
      ORDER BY name_en, id
      LIMIT $3 OFFSET $4`,
    [includeInactive, districtId, limit, offset],
  );
  return rows;
};
