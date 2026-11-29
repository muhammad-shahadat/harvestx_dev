const asJson = (value) => (value === null ? null : JSON.stringify(value));

// Call inside the transaction that makes the change (FR-36h). The table is append-only.
export const insertAuditEntry = async (
  client,
  {
    actorId = null,
    actorType = 'user',
    action,
    entityType,
    entityId,
    reason = null,
    oldValues = null,
    newValues = null,
    ip = null,
  },
) => {
  await client.query(
    `INSERT INTO audit_entries (actor_id, actor_type, action, entity_type, entity_id, reason,
                                old_values, new_values, ip)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      actorId,
      actorType,
      action,
      entityType,
      entityId,
      reason,
      asJson(oldValues),
      asJson(newValues),
      ip,
    ],
  );
};

// `from` and `to` are Dhaka calendar days, both included.
const FILTER = `($1::uuid IS NULL OR a.actor_id = $1)
        AND ($2::entity_type IS NULL OR a.entity_type = $2)
        AND ($3::text IS NULL OR a.entity_id = $3)
        AND ($4::text IS NULL OR a.action = $4)
        AND ($5::date IS NULL OR a.created_at >= $5::date::timestamp AT TIME ZONE 'Asia/Dhaka')
        AND ($6::date IS NULL
             OR a.created_at < ($6::date + 1)::timestamp AT TIME ZONE 'Asia/Dhaka')`;

const filterValues = ({ actorId, entityType, entityId, action, from, to }) => [
  actorId,
  entityType,
  entityId,
  action,
  from,
  to,
];

export const countAuditEntries = async (client, filter) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM audit_entries a WHERE ${FILTER}`,
    filterValues(filter),
  );
  return rows[0].total;
};

export const findAuditEntries = async (client, filter, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT a.id, a.actor_id, a.actor_type, u.full_name AS actor_name, a.action, a.entity_type,
            a.entity_id, a.reason, a.old_values, a.new_values, host(a.ip) AS ip, a.created_at
       FROM audit_entries a
       LEFT JOIN users u ON u.id = a.actor_id
      WHERE ${FILTER}
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT $7 OFFSET $8`,
    [...filterValues(filter), limit, offset],
  );
  return rows;
};
