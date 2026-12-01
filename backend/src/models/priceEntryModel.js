// Retail and farm-gate price observations (FR-33, FR-34). They belong to no user: writes come from
// routes behind requirePermission('price_entries'), and the sidebar read is public to logged-in users.

const SELECT_ENTRY = `
  SELECT p.id, p.price_type, p.crop_id, c.name_bn AS crop_name_bn, c.name_en AS crop_name_en,
         p.market_id, m.name_bn AS market_name_bn, m.name_en AS market_name_en, m.district_id,
         p.price, p.unit_id, un.code AS unit_code, p.price_per_kg, p.observed_on, p.source,
         p.is_expired, p.expired_at, p.expired_reason, p.created_by, p.created_at, p.updated_at,
         EXISTS (SELECT 1 FROM current_price_entries cur WHERE cur.id = p.id) AS is_current
    FROM price_entries p
    JOIN crops c   ON c.id = p.crop_id
    JOIN markets m ON m.id = p.market_id
    JOIN units un  ON un.id = p.unit_id`;

// $1 price type, $2 crop, $3 market.
const FILTER = `($1::price_type IS NULL OR p.price_type = $1)
        AND ($2::integer IS NULL OR p.crop_id = $2)
        AND ($3::integer IS NULL OR p.market_id = $3)`;

const filterValues = ({ priceType, cropId, marketId }) => [priceType, cropId, marketId];

export const countPriceEntries = async (client, filter) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM price_entries p WHERE ${FILTER}`,
    filterValues(filter),
  );
  return rows[0].total;
};

export const findPriceEntries = async (client, filter, { limit, offset }) => {
  const { rows } = await client.query(
    `${SELECT_ENTRY}
      WHERE ${FILTER}
      ORDER BY p.observed_on DESC, p.created_at DESC, p.id
      LIMIT $4 OFFSET $5`,
    [...filterValues(filter), limit, offset],
  );
  return rows;
};

export const findPriceEntryById = async (client, id) => {
  const { rows } = await client.query(`${SELECT_ENTRY} WHERE p.id = $1`, [id]);
  return rows[0] ?? null;
};

export const lockPriceEntryById = async (client, id) => {
  const { rows } = await client.query(
    `SELECT id, price_type, crop_id, market_id, price, unit_id, observed_on, source, is_expired
       FROM price_entries
      WHERE id = $1
        FOR UPDATE`,
    [id],
  );
  return rows[0] ?? null;
};

// "Today" is the Dhaka calendar day. A future observation would count as current for too long.
export const isPastOrToday = async (client, date) => {
  const { rows } = await client.query('SELECT $1::date <= dhaka_today() AS ok', [date]);
  return rows[0].ok;
};

// price_per_kg is numeric(14,4) and must be above zero; the trigger would otherwise overflow.
export const fitsPricePerKg = async (client, price, unitId) => {
  const { rows } = await client.query(
    `SELECT round($1::numeric / kg_equivalent, 4) BETWEEN 0.0001 AND 9999999999.9999 AS fits
       FROM units
      WHERE id = $2`,
    [price, unitId],
  );
  return rows[0]?.fits ?? false;
};

// The trigger sets price_per_kg from the unit.
export const insertPriceEntry = async (client, entry, createdBy) => {
  const { rows } = await client.query(
    `INSERT INTO price_entries (price_type, crop_id, market_id, price, unit_id, observed_on,
                                source, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id`,
    [
      entry.price_type,
      entry.crop_id,
      entry.market_id,
      entry.price,
      entry.unit_id,
      entry.observed_on,
      entry.source,
      createdBy,
    ],
  );
  return rows[0].id;
};

// Column names come from this list, never from the request.
export const PRICE_ENTRY_FIELDS = [
  'price_type',
  'crop_id',
  'market_id',
  'price',
  'unit_id',
  'observed_on',
  'source',
];

export const updatePriceEntry = async (client, id, changes) => {
  const columns = PRICE_ENTRY_FIELDS.filter((column) => changes[column] !== undefined);
  const assignments = columns.map((column, index) => `${column} = $${index + 2}`);
  await client.query(`UPDATE price_entries SET ${assignments.join(', ')} WHERE id = $1`, [
    id,
    ...columns.map((column) => changes[column]),
  ]);
};

export const markPriceEntryExpired = async (client, id) => {
  await client.query(
    `UPDATE price_entries
        SET is_expired = true, expired_at = now(), expired_reason = 'manual'
      WHERE id = $1 AND NOT is_expired`,
    [id],
  );
};

// FR-34d. Locked rows are being corrected right now; the next run picks them up.
export const expireStalePriceEntries = async (client, limit) => {
  const { rowCount } = await client.query(
    `WITH stale AS (
       SELECT p.id
         FROM price_entries p
        WHERE NOT p.is_expired
          AND p.observed_on < dhaka_today() - (SELECT (value #>> '{}')::int
                                                 FROM current_business_settings
                                                WHERE key = 'price_freshness_days')
        ORDER BY p.observed_on, p.id
        LIMIT $1
          FOR UPDATE SKIP LOCKED
     )
     UPDATE price_entries p
        SET is_expired = true, expired_at = now(), expired_reason = 'auto'
       FROM stale
      WHERE p.id = stale.id`,
    [limit],
  );
  return rowCount;
};

// Append-only (FR-34b).
export const insertPriceEntryRevision = async (
  client,
  { entryId, oldValues, newValues, changedBy, reason },
) => {
  await client.query(
    `INSERT INTO price_entry_revisions (price_entry_id, old_values, new_values, changed_by, reason)
     VALUES ($1, $2, $3, $4, $5)`,
    [entryId, JSON.stringify(oldValues), JSON.stringify(newValues), changedBy, reason],
  );
};

export const countPriceEntryRevisions = async (client, entryId) => {
  const { rows } = await client.query(
    'SELECT count(*)::int AS total FROM price_entry_revisions WHERE price_entry_id = $1',
    [entryId],
  );
  return rows[0].total;
};

export const findPriceEntryRevisions = async (client, entryId, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT id, old_values, new_values, changed_by, reason, changed_at
       FROM price_entry_revisions
      WHERE price_entry_id = $1
      ORDER BY changed_at DESC, id DESC
      LIMIT $2 OFFSET $3`,
    [entryId, limit, offset],
  );
  return rows;
};

// FR-33b: current retail prices of the crops live in the upazila $1, from active markets in its
// district and the Dhaka reference markets.
const SIDEBAR = `FROM current_price_entries p
       JOIN markets m ON m.id = p.market_id AND m.is_active
      WHERE p.price_type = 'retail'
        AND (m.is_dhaka_reference
             OR m.district_id = (SELECT district_id FROM upazilas WHERE id = $1))
        AND p.crop_id IN (SELECT crop_id FROM live_listings WHERE upazila_id = $1)`;

export const countRetailPrices = async (client, upazilaId) => {
  const { rows } = await client.query(`SELECT count(*)::int AS total ${SIDEBAR}`, [upazilaId]);
  return rows[0].total;
};

export const findRetailPrices = async (client, upazilaId, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT e.id, e.crop_id, c.name_bn AS crop_name_bn, c.name_en AS crop_name_en,
            e.market_id, m.name_bn AS market_name_bn, m.name_en AS market_name_en,
            m.district_id, m.is_dhaka_reference, e.price, e.unit_id, un.code AS unit_code,
            un.name_bn AS unit_name_bn, un.name_en AS unit_name_en, e.observed_on, e.source
       FROM (SELECT p.id, p.crop_id, p.market_id, p.price, p.unit_id, p.observed_on, p.source
             ${SIDEBAR}) e
       JOIN crops c   ON c.id = e.crop_id
       JOIN markets m ON m.id = e.market_id
       JOIN units un  ON un.id = e.unit_id
      ORDER BY c.name_en, e.observed_on DESC, e.id
      LIMIT $2 OFFSET $3`,
    [upazilaId, limit, offset],
  );
  return rows;
};
