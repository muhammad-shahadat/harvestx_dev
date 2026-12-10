// FR-31, FR-32. Stable codes; the client words them in Bengali or English.

export const PAYOUT_METHOD_KINDS = ['mfs', 'bank'];
export const PAYOUT_METHOD_STATUSES = ['pending_verification', 'verified', 'rejected', 'superseded'];

export const PROVIDER_MAX = 100;
export const ACCOUNT_NAME_MAX = 100;
export const BRANCH_MAX = 100;
// Covers mobile wallet numbers (11 or 12 digits) and bank account numbers.
export const ACCOUNT_NUMBER_PATTERN = /^\d{8,20}$/;
export const ROUTING_NUMBER_PATTERN = /^\d{9}$/;

export const PAYOUT_REASON_MAX = 500;
export const PAYOUT_REFERENCE_MAX = 100;

// The values of the payout_status enum (FR-32b).
export const PAYOUT_STATUSES = ['pending', 'processing', 'paid', 'failed', 'reversed'];

// GET /admin/settlements. `due` is an eligible statement with money no payout covers yet.
export const SETTLEMENT_VIEWS = ['eligible', 'held', 'due'];

export const PAYOUT_PERMISSION = 'payouts';

// FR-36h. To the farmer.
export const PAYOUT_METHOD_NOTIFICATIONS = {
  verified: 'payout_method.verified',
  rejected: 'payout_method.rejected',
};

// FR-32f: one for every status a payout takes. To the farmer.
export const PAYOUT_NOTIFICATIONS = {
  pending: 'payout.pending',
  processing: 'payout.processing',
  paid: 'payout.paid',
  failed: 'payout.failed',
  reversed: 'payout.reversed',
};
