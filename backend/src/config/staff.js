// These mirror the user_role and staff_permission enums in schema.sql.
export const USER_ROLES = ['general_user', 'farmer', 'buyer', 'admin', 'logistics_operator'];
export const ACCOUNT_STATUSES = [
  'pending_email_verification',
  'active',
  'suspended',
  'banned',
  'deactivated',
];
export const STAFF_ROLES = ['admin', 'logistics_operator'];
export const STAFF_PERMISSIONS = [
  'approvals',
  'listing_moderation',
  'reports',
  'refunds',
  'payouts',
  'price_entries',
  'master_data',
  'settings',
  'reconciliation',
  'logistics',
  'user_management',
  'audit_view',
];
