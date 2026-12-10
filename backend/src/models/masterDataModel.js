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

const SELECT_CROP = `
  SELECT c.id, c.name_bn, c.name_en, c.is_active,
         coalesce(
           (SELECT json_agg(json_build_object('id', a.id, 'alias', a.alias, 'lang', a.lang)
                            ORDER BY a.id)
              FROM crop_aliases a
             WHERE a.crop_id = c.id),
           '[]'::json
         ) AS aliases
    FROM crops c`;

export const findCrops = async (client, { includeInactive, limit, offset }) => {
  const { rows } = await client.query(
    `${SELECT_CROP}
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

export const isActiveCrop = async (client, cropId) => {
  const { rowCount } = await client.query('SELECT 1 FROM crops WHERE id = $1 AND is_active', [
    cropId,
  ]);
  return rowCount > 0;
};

export const isActiveUnit = async (client, unitId) => {
  const { rowCount } = await client.query('SELECT 1 FROM units WHERE id = $1 AND is_active', [
    unitId,
  ]);
  return rowCount > 0;
};

export const isActiveMarket = async (client, marketId) => {
  const { rowCount } = await client.query('SELECT 1 FROM markets WHERE id = $1 AND is_active', [
    marketId,
  ]);
  return rowCount > 0;
};

export const upazilaExists = async (client, upazilaId) => {
  const { rowCount } = await client.query('SELECT 1 FROM upazilas WHERE id = $1', [upazilaId]);
  return rowCount > 0;
};

// Everything below is for staff with the master_data permission (FR-36g).

export const cropExists = async (client, cropId) => {
  const { rowCount } = await client.query('SELECT 1 FROM crops WHERE id = $1', [cropId]);
  return rowCount > 0;
};

// Each table's readable and changeable columns. Table and column names come from here only,
// never from the request.
const TABLES = {
  crops: {
    columns: ['id', 'name_bn', 'name_en', 'is_active'],
    updatable: ['name_bn', 'name_en', 'is_active'],
  },
  units: {
    columns: ['id', 'code', 'name_bn', 'name_en', 'kg_equivalent', 'is_active'],
    // The code is the unit's stable identifier for clients.
    updatable: ['name_bn', 'name_en', 'kg_equivalent', 'is_active'],
  },
  districts: {
    columns: ['id', 'name_bn', 'name_en', 'division_name_en'],
    updatable: ['name_bn', 'name_en'],
  },
  upazilas: {
    columns: ['id', 'district_id', 'name_bn', 'name_en'],
    // Composite foreign keys pin an upazila to its district, so only the names change.
    updatable: ['name_bn', 'name_en'],
  },
  markets: {
    columns: [
      'id',
      'name_bn',
      'name_en',
      'district_id',
      'upazila_id',
      'is_dhaka_reference',
      'is_active',
    ],
    updatable: ['name_bn', 'name_en', 'upazila_id', 'is_dhaka_reference', 'is_active'],
  },
};

const findRow = async (client, table, id, lock) => {
  const { rows } = await client.query(
    `SELECT ${TABLES[table].columns.join(', ')}
       FROM ${table}
      WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
    [id],
  );
  return rows[0] ?? null;
};

const insertRow = async (client, table, values) => {
  const columns = Object.keys(values);
  const { rows } = await client.query(
    `INSERT INTO ${table} (${columns.join(', ')})
     VALUES (${columns.map((column, index) => `$${index + 1}`).join(', ')})
     RETURNING id`,
    columns.map((column) => values[column]),
  );
  return rows[0].id;
};

const updateRow = async (client, table, id, changes) => {
  const columns = TABLES[table].updatable.filter((column) => changes[column] !== undefined);
  if (columns.length === 0) {
    return;
  }
  const assignments = columns.map((column, index) => `${column} = $${index + 2}`);
  await client.query(`UPDATE ${table} SET ${assignments.join(', ')} WHERE id = $1`, [
    id,
    ...columns.map((column) => changes[column]),
  ]);
};

export const findCropById = async (client, cropId) => {
  const { rows } = await client.query(`${SELECT_CROP} WHERE c.id = $1`, [cropId]);
  return rows[0] ?? null;
};
export const lockCropById = (client, id) => findRow(client, 'crops', id, true);
export const insertCrop = (client, { name_bn, name_en }) =>
  insertRow(client, 'crops', { name_bn, name_en });
export const updateCrop = (client, id, changes) => updateRow(client, 'crops', id, changes);

export const insertCropAlias = async (client, cropId, { alias, lang }) => {
  const { rows } = await client.query(
    `INSERT INTO crop_aliases (crop_id, alias, lang)
     VALUES ($1, $2, $3)
     RETURNING id, crop_id, alias, lang`,
    [cropId, alias, lang],
  );
  return rows[0];
};

// Decision 9: the one hard delete on master data. The alias must belong to the crop.
export const deleteCropAlias = async (client, cropId, aliasId) => {
  const { rows } = await client.query(
    `DELETE FROM crop_aliases
      WHERE id = $2 AND crop_id = $1
      RETURNING id, crop_id, alias, lang`,
    [cropId, aliasId],
  );
  return rows[0] ?? null;
};

export const findUnitById = (client, id) => findRow(client, 'units', id, false);
export const lockUnitById = (client, id) => findRow(client, 'units', id, true);
export const insertUnit = (client, { code, name_bn, name_en, kg_equivalent }) =>
  insertRow(client, 'units', { code, name_bn, name_en, kg_equivalent });
export const updateUnit = (client, id, changes) => updateRow(client, 'units', id, changes);

export const findDistrictById = (client, id) => findRow(client, 'districts', id, false);
export const lockDistrictById = (client, id) => findRow(client, 'districts', id, true);
export const updateDistrict = (client, id, changes) =>
  updateRow(client, 'districts', id, changes);

export const findUpazilaById = (client, id) => findRow(client, 'upazilas', id, false);
export const lockUpazilaById = (client, id) => findRow(client, 'upazilas', id, true);
export const insertUpazila = (client, { district_id, name_bn, name_en }) =>
  insertRow(client, 'upazilas', { district_id, name_bn, name_en });
export const updateUpazila = (client, id, changes) => updateRow(client, 'upazilas', id, changes);

export const findMarketById = (client, id) => findRow(client, 'markets', id, false);
export const lockMarketById = (client, id) => findRow(client, 'markets', id, true);
export const insertMarket = (
  client,
  { name_bn, name_en, district_id, upazila_id, is_dhaka_reference },
) =>
  insertRow(client, 'markets', { name_bn, name_en, district_id, upazila_id, is_dhaka_reference });
export const updateMarket = (client, id, changes) => updateRow(client, 'markets', id, changes);
