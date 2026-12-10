/** Filters of the audit log, in the order they are shown. They live in the URL as query parameters. */
export const AUDIT_FILTER_KEYS = ['actor_id', 'entity_type', 'entity_id', 'action', 'from', 'to'];

// The entity_type enum (backend/src/validators/auditValidator.js).
export const AUDIT_ENTITY_TYPES = [
  'user', 'role_application', 'listing', 'listing_revision', 'listing_photo', 'conversation',
  'message', 'report', 'aggregation_threshold', 'aggregation_pool', 'order',
  'order_change_proposal', 'cancellation_request', 'payment', 'invoice', 'refund', 'shipment',
  'delivery_run', 'complaint', 'payout_method', 'settlement', 'payout', 'price_entry',
  'demand_request', 'demand_offer', 'support_request', 'business_setting', 'policy_document',
  'promotion', 'reconciliation_item', 'district', 'upazila', 'market', 'crop', 'unit',
  'service_area', 'delivery_route', 'delivery_partner',
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Query parameters for the API: only filters that have a value. */
export function auditQuery(searchParams, limit) {
  const query = { page: Number(searchParams.get('page')) || 1, limit };
  for (const key of AUDIT_FILTER_KEYS) {
    const value = searchParams.get(key);
    if (value) query[key] = value;
  }
  return query;
}

/** Errors (as i18n keys) of a filter draft; an empty object means it can be applied. */
export function auditFilterErrors(draft) {
  const errors = {};
  if (draft.actor_id && !UUID.test(draft.actor_id.trim())) errors.actor_id = 'admin.audit.actorInvalid';
  if (draft.from && draft.to && draft.from > draft.to) errors.to = 'admin.audit.rangeInvalid';
  return errors;
}
