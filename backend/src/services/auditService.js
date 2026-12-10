import { insertAuditEntry } from '../models/auditModel.js';

// The fields of `after` whose value differs from `before`, as old and new values for an audit
// entry (FR-36h). Values are compared as text: pg returns numerics as strings already, and
// String() of a Date would drop the milliseconds.
const asText = (value) => (value instanceof Date ? value.toISOString() : String(value));

export const changedValues = (before, after, fields) => {
  const changed = fields.filter((field) => asText(before[field]) !== asText(after[field]));
  if (changed.length === 0) {
    return null;
  }
  const pick = (row) => Object.fromEntries(changed.map((field) => [field, row[field]]));
  return { oldValues: pick(before), newValues: pick(after) };
};

// `actor` is { actorId, ip }, from the request.
export const auditChange = (client, actor, { action, entityType, entityId, ...values }) =>
  insertAuditEntry(client, {
    ...values,
    actorId: actor.actorId,
    ip: actor.ip,
    action,
    entityType,
    entityId: String(entityId),
  });
