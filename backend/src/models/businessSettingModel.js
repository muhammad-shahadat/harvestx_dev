// FR-10a limits, kept as business settings so administrators can change them.
export const findUploadLimits = async (client) => {
  const { rows } = await client.query(
    `SELECT key, value
       FROM current_business_settings
      WHERE key = ANY($1::text[])`,
    [['image_max_bytes', 'image_allowed_types']],
  );
  const settings = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  return { maxBytes: settings.image_max_bytes, allowedTypes: settings.image_allowed_types };
};
