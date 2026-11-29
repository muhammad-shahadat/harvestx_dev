const COLUMNS = `id, name, kind, value, starts_at, ends_at, district_id, crop_id, min_subtotal,
         is_active, created_by, created_at, updated_at`;

const FILTER = '($1::boolean IS NULL OR is_active = $1)';

export const countPromotions = async (client, { isActive }) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM promotions WHERE ${FILTER}`,
    [isActive],
  );
  return rows[0].total;
};

export const findPromotions = async (client, { isActive }, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}
       FROM promotions
      WHERE ${FILTER}
      ORDER BY starts_at DESC, id
      LIMIT $2 OFFSET $3`,
    [isActive, limit, offset],
  );
  return rows;
};

export const findPromotionById = async (client, id) => {
  const { rows } = await client.query(`SELECT ${COLUMNS} FROM promotions WHERE id = $1`, [id]);
  return rows[0] ?? null;
};

export const lockPromotionById = async (client, id) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS} FROM promotions WHERE id = $1 FOR UPDATE`,
    [id],
  );
  return rows[0] ?? null;
};

// Instants arrive as ISO 8601 text with a zone; PostgreSQL parses them.
export const insertPromotion = async (client, promotion) => {
  const { rows } = await client.query(
    `INSERT INTO promotions (name, kind, value, starts_at, ends_at, district_id, crop_id,
                             min_subtotal, is_active, created_by)
     VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz, $6, $7, $8, $9, $10)
     RETURNING id`,
    [
      promotion.name,
      promotion.kind,
      promotion.value,
      promotion.starts_at,
      promotion.ends_at,
      promotion.district_id,
      promotion.crop_id,
      promotion.min_subtotal,
      promotion.is_active,
      promotion.created_by,
    ],
  );
  return rows[0].id;
};

// Column names come from this list, never from the request.
export const PROMOTION_FIELDS = [
  'name',
  'kind',
  'value',
  'starts_at',
  'ends_at',
  'district_id',
  'crop_id',
  'min_subtotal',
  'is_active',
];

export const updatePromotion = async (client, id, changes) => {
  const columns = PROMOTION_FIELDS.filter((column) => changes[column] !== undefined);
  const assignments = columns.map((column, index) => `${column} = $${index + 2}`);
  await client.query(`UPDATE promotions SET ${assignments.join(', ')} WHERE id = $1`, [
    id,
    ...columns.map((column) => changes[column]),
  ]);
};
