// FR-27b: transport partners are records that operations keep, not users. Staff data, so there is
// no owner filter; the route requires `logistics`.

const COLUMNS = `id, name, contact_phone, vehicle_type, vehicle_reg, notes, is_active, created_by,
         created_at, updated_at`;

const FILTER = '($1::boolean IS NULL OR is_active = $1)';

export const countDeliveryPartners = async (client, { isActive }) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM delivery_partners WHERE ${FILTER}`,
    [isActive],
  );
  return rows[0].total;
};

export const findDeliveryPartners = async (client, { isActive }, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}
       FROM delivery_partners
      WHERE ${FILTER}
      ORDER BY name, id
      LIMIT $2 OFFSET $3`,
    [isActive, limit, offset],
  );
  return rows;
};

// FOR SHARE: a partner is not switched off while a run is being given to them.
export const lockDeliveryPartnerForUse = async (client, id) => {
  const { rows } = await client.query(
    'SELECT id, is_active, vehicle_reg FROM delivery_partners WHERE id = $1 FOR SHARE',
    [id],
  );
  return rows[0] ?? null;
};

export const insertDeliveryPartner = async (client, partner, createdBy) => {
  const { rows } = await client.query(
    `INSERT INTO delivery_partners (name, contact_phone, vehicle_type, vehicle_reg, notes,
                                    created_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING ${COLUMNS}`,
    [
      partner.name,
      partner.contact_phone,
      partner.vehicle_type,
      partner.vehicle_reg,
      partner.notes,
      createdBy,
    ],
  );
  return rows[0];
};

// Column names come from this list, never from the request.
export const DELIVERY_PARTNER_FIELDS = [
  'name',
  'contact_phone',
  'vehicle_type',
  'vehicle_reg',
  'notes',
  'is_active',
];

export const updateDeliveryPartner = async (client, id, changes) => {
  const columns = DELIVERY_PARTNER_FIELDS.filter((column) => changes[column] !== undefined);
  const assignments = columns.map((column, index) => `${column} = $${index + 2}`);
  const { rows } = await client.query(
    `UPDATE delivery_partners SET ${assignments.join(', ')} WHERE id = $1 RETURNING ${COLUMNS}`,
    [id, ...columns.map((column) => changes[column])],
  );
  return rows[0] ?? null;
};
