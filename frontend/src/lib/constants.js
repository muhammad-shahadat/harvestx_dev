/** Role names, exactly as the backend sends them (backend/src/config/staff.js). */
export const ROLES = Object.freeze({
  GENERAL_USER: 'general_user',
  FARMER: 'farmer',
  BUYER: 'buyer',
  ADMIN: 'admin',
  LOGISTICS_OPERATOR: 'logistics_operator',
});

/** Staff permissions. "logistics" is a permission, not a role. */
export const PERMISSIONS = Object.freeze({
  APPROVALS: 'approvals',
  LISTING_MODERATION: 'listing_moderation',
  REPORTS: 'reports',
  REFUNDS: 'refunds',
  PAYOUTS: 'payouts',
  PRICE_ENTRIES: 'price_entries',
  MASTER_DATA: 'master_data',
  SETTINGS: 'settings',
  RECONCILIATION: 'reconciliation',
  LOGISTICS: 'logistics',
  USER_MANAGEMENT: 'user_management',
  AUDIT_VIEW: 'audit_view',
});
