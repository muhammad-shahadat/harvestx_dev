import { ROLES } from '@/lib/constants';

/** Account statuses each action accepts (backend/src/services/accountService.js). */
const ALLOWED_FROM = {
  suspend: ['active'],
  ban: ['active', 'suspended', 'pending_email_verification'],
  reinstate: ['suspended', 'banned'],
};

/**
 * Actions the admin may take on a user, in display order. Staff accounts are deactivated on the staff page instead.
 * Withdrawing verification belongs to the `approvals` permission and only applies to a farmer.
 */
export function userActions(user, { canApprove }) {
  if (!user || user.role === ROLES.ADMIN || user.role === ROLES.LOGISTICS_OPERATOR) return [];
  const actions = Object.keys(ALLOWED_FROM).filter((action) => ALLOWED_FROM[action].includes(user.account_status));
  if (canApprove && user.role === ROLES.FARMER) actions.push('withdraw-verification');
  return actions;
}
