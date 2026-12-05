// FR-10a and FR-10f limits, kept as business settings so administrators can change them.
export const findUploadLimits = async (client) => {
  const { rows } = await client.query(
    `SELECT key, value
       FROM current_business_settings
      WHERE key = ANY($1::text[])`,
    [['image_max_bytes', 'image_allowed_types', 'image_max_count']],
  );
  const settings = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  return {
    maxBytes: settings.image_max_bytes,
    allowedTypes: settings.image_allowed_types,
    maxCount: settings.image_max_count,
  };
};

// Numbers are stored as jsonb numbers. For staff screens they are read back as text, converted
// here in SQL, so money and rates never become JS floats. Settings nest at most one level.
export const valueAsText = (column) => `CASE jsonb_typeof(${column})
           WHEN 'number' THEN to_jsonb(${column} #>> '{}')
           WHEN 'object' THEN (
             SELECT jsonb_object_agg(
                      e.key,
                      CASE jsonb_typeof(e.value)
                        WHEN 'number' THEN to_jsonb(e.value #>> '{}')
                        ELSE e.value
                      END)
               FROM jsonb_each(${column}) e)
           ELSE ${column}
         END`;

export const findCurrentSettings = async (client) => {
  const { rows } = await client.query(
    `SELECT s.key, ${valueAsText('s.value')} AS value, s.version, s.effective_from, s.set_by
       FROM current_business_settings s
      ORDER BY s.key`,
  );
  return rows;
};

export const findCurrentSetting = async (client, key) => {
  const { rows } = await client.query(
    `SELECT s.key, ${valueAsText('s.value')} AS value, s.version
       FROM current_business_settings s
      WHERE s.key = $1`,
    [key],
  );
  return rows[0] ?? null;
};

const SELECT_VERSION = `SELECT b.id, b.key, ${valueAsText('b.value')} AS value, b.version,
            b.effective_from, b.set_by, b.reason, b.created_at
       FROM business_settings b`;

export const countSettingVersions = async (client, key) => {
  const { rows } = await client.query(
    'SELECT count(*)::int AS total FROM business_settings WHERE key = $1',
    [key],
  );
  return rows[0].total;
};

export const findSettingVersions = async (client, key, { limit, offset }) => {
  const { rows } = await client.query(
    `${SELECT_VERSION}
      WHERE b.key = $1
      ORDER BY b.version DESC
      LIMIT $2 OFFSET $3`,
    [key, limit, offset],
  );
  return rows;
};

export const findSettingVersionById = async (client, id) => {
  const { rows } = await client.query(`${SELECT_VERSION} WHERE b.id = $1`, [id]);
  return rows[0] ?? null;
};

// The table is append-only and the app role may not UPDATE it, so its rows cannot be locked
// with FOR UPDATE. One lock per key makes "highest version + 1" safe; UNIQUE (key, version) is
// the backstop.
export const lockSettingKey = async (client, key) => {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('business_setting:' || $1))", [key]);
};

// `valueJson` is JSON text built by config/businessSettings.js.
export const insertSettingVersion = async (client, { key, valueJson, setBy, reason }) => {
  const { rows } = await client.query(
    `INSERT INTO business_settings (key, value, version, set_by, reason)
     SELECT $1::text, $2::jsonb, coalesce(max(version), 0) + 1, $3, $4
       FROM business_settings
      WHERE key = $1::text
     RETURNING id`,
    [key, valueJson, setBy, reason],
  );
  return rows[0].id;
};
