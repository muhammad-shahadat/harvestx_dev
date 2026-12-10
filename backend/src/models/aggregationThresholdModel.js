// FR-16. Thresholds are master data kept as history: a change deactivates the old row and inserts
// a new one (FR-16c), so a row is never edited except to be deactivated.

// Serialises everything that decides whether orders of one district and crop pool (FR-17d).
// Accepting an order takes it shared, so accepts never wait on each other here (they meet on the
// pool row instead); a threshold change takes it exclusively, so an accept never pools against a
// threshold that is being replaced. Every statement after the lock sees the committed change.
export const lockAggregationKey = async (client, districtId, cropId, { shared }) => {
  const fn = shared ? 'pg_advisory_xact_lock_shared' : 'pg_advisory_xact_lock';
  await client.query(
    `SELECT ${fn}(hashtext('aggregation:' || $1::int || ':' || $2::int))`,
    [districtId, cropId],
  );
};

export const findActiveThreshold = async (client, districtId, cropId) => {
  const { rows } = await client.query(
    `SELECT id, min_kg
       FROM aggregation_thresholds
      WHERE district_id = $1 AND crop_id = $2 AND is_active`,
    [districtId, cropId],
  );
  return rows[0] ?? null;
};

export const lockActiveThreshold = async (client, districtId, cropId) => {
  const { rows } = await client.query(
    `SELECT id, district_id, crop_id, min_kg, set_by, created_at
       FROM aggregation_thresholds
      WHERE district_id = $1 AND crop_id = $2 AND is_active
        FOR UPDATE`,
    [districtId, cropId],
  );
  return rows[0] ?? null;
};

// Conditional, so two deactivations of one row cannot both succeed.
export const deactivateThreshold = async (client, thresholdId) => {
  const { rows } = await client.query(
    `UPDATE aggregation_thresholds
        SET is_active = false, deactivated_at = now()
      WHERE id = $1 AND is_active
     RETURNING id, district_id, crop_id, min_kg`,
    [thresholdId],
  );
  return rows[0] ?? null;
};

export const insertThreshold = async (client, { districtId, cropId, minKg, setBy }) => {
  const { rows } = await client.query(
    `INSERT INTO aggregation_thresholds (district_id, crop_id, min_kg, set_by)
     VALUES ($1, $2, $3::numeric, $4)
     RETURNING id`,
    [districtId, cropId, minKg, setBy],
  );
  return rows[0];
};

const COLUMNS = `t.id, t.district_id, d.name_bn AS district_name_bn, d.name_en AS district_name_en,
         t.crop_id, c.name_bn AS crop_name_bn, c.name_en AS crop_name_en, t.min_kg,
         t.is_active, t.set_by, t.created_at, t.deactivated_at`;

const JOINS = `FROM aggregation_thresholds t
       JOIN districts d ON d.id = t.district_id
       JOIN crops c     ON c.id = t.crop_id`;

export const findThresholdById = async (client, thresholdId) => {
  const { rows } = await client.query(`SELECT ${COLUMNS} ${JOINS} WHERE t.id = $1`, [thresholdId]);
  return rows[0] ?? null;
};

const FILTER = `($1::smallint IS NULL OR t.district_id = $1)
        AND ($2::integer IS NULL OR t.crop_id = $2)
        AND ($3::boolean IS NULL OR t.is_active = $3)`;

const filterValues = ({ districtId, cropId, isActive }) => [districtId, cropId, isActive];

export const countThresholds = async (client, filter) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM aggregation_thresholds t WHERE ${FILTER}`,
    filterValues(filter),
  );
  return rows[0].total;
};

export const findThresholds = async (client, filter, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}
       ${JOINS}
      WHERE ${FILTER}
      ORDER BY t.created_at DESC, t.id
      LIMIT $4 OFFSET $5`,
    [...filterValues(filter), limit, offset],
  );
  return rows;
};
