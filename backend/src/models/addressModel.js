const SELECT_ADDRESS = `
  SELECT a.id, a.label, a.district_id, d.name_bn AS district_name_bn,
         d.name_en AS district_name_en, a.upazila_id, u.name_bn AS upazila_name_bn,
         u.name_en AS upazila_name_en, a.address_line, a.landmark, a.purpose, a.is_default,
         a.created_at, a.updated_at
    FROM addresses a
    JOIN districts d ON d.id = a.district_id
    JOIN upazilas u  ON u.id = a.upazila_id`;

export const countAddresses = async (client, userId) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total
       FROM addresses
      WHERE user_id = $1 AND archived_at IS NULL`,
    [userId],
  );
  return rows[0].total;
};

export const findAddresses = async (client, userId, { limit, offset }) => {
  const { rows } = await client.query(
    `${SELECT_ADDRESS}
      WHERE a.user_id = $1 AND a.archived_at IS NULL
      ORDER BY a.is_default DESC, a.created_at DESC, a.id
      LIMIT $2 OFFSET $3`,
    [userId, limit, offset],
  );
  return rows;
};

// Archived addresses are treated as gone.
export const findAddressById = async (client, userId, addressId) => {
  const { rows } = await client.query(
    `${SELECT_ADDRESS}
      WHERE a.id = $2 AND a.user_id = $1 AND a.archived_at IS NULL`,
    [userId, addressId],
  );
  return rows[0] ?? null;
};

export const insertAddress = async (client, userId, address) => {
  const { rows } = await client.query(
    `INSERT INTO addresses (user_id, label, district_id, upazila_id, address_line, landmark,
                            purpose, is_default)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id`,
    [
      userId,
      address.label,
      address.district_id,
      address.upazila_id,
      address.address_line,
      address.landmark,
      address.purpose,
      address.is_default,
    ],
  );
  return rows[0].id;
};

// Column names come from this list, never from the request.
const ADDRESS_COLUMNS = [
  'label',
  'district_id',
  'upazila_id',
  'address_line',
  'landmark',
  'purpose',
  'is_default',
];

export const updateAddress = async (client, userId, addressId, changes) => {
  const columns = ADDRESS_COLUMNS.filter((column) => changes[column] !== undefined);
  const assignments = columns.map((column, index) => `${column} = $${index + 3}`);
  await client.query(
    `UPDATE addresses SET ${assignments.join(', ')}
      WHERE id = $2 AND user_id = $1 AND archived_at IS NULL`,
    [userId, addressId, ...columns.map((column) => changes[column])],
  );
};

export const clearDefaultAddress = async (client, userId) => {
  await client.query(
    `UPDATE addresses SET is_default = false
      WHERE user_id = $1 AND is_default AND archived_at IS NULL`,
    [userId],
  );
};

export const archiveAddress = async (client, userId, addressId) => {
  await client.query(
    `UPDATE addresses SET archived_at = now(), is_default = false
      WHERE id = $2 AND user_id = $1 AND archived_at IS NULL`,
    [userId, addressId],
  );
};

export const hasDefaultAddress = async (client, userId) => {
  const { rowCount } = await client.query(
    `SELECT 1 FROM addresses WHERE user_id = $1 AND is_default AND archived_at IS NULL`,
    [userId],
  );
  return rowCount > 0;
};
