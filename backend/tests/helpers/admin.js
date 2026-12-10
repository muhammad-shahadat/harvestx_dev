import { query } from './auth.js';
import { createAccount, createAdmin } from './staff.js';

// Callers a staff route must refuse with 403: a general user, an administrator without the
// permission, and logistics staff who hold it (the permission alone is not enough).
export const createRefusedCallers = async (cleanup, permission) => [
  await createAccount({ cleanup }),
  await createAdmin([permission === 'settings' ? 'master_data' : 'settings'], { cleanup }),
  await createAccount({ cleanup, role: 'logistics_operator', permissions: [permission] }),
];

export const auditOf = (entityType, entityId) =>
  query(
    `SELECT actor_id, action, reason, old_values, new_values
       FROM audit_entries
      WHERE entity_type = $1 AND entity_id = $2
      ORDER BY id`,
    [entityType, String(entityId)],
  );

export const fieldsIn = (res) => res.body.errors.map((error) => error.field).sort();
