import createHttpError from 'http-errors';
import { STAFF_ROLES } from '../config/staff.js';
import { insertAccountRestriction } from '../models/accountRestrictionModel.js';
import { updateAccountStatus, updateUserRole } from '../models/adminUserModel.js';
import { insertAuditEntry } from '../models/auditModel.js';
import { invalidateAuthTokens } from '../models/authTokenModel.js';
import { onCommit } from '../config/db.js';
import { revokeAllSessions } from '../models/userSessionModel.js';
import { notifyUser } from './notificationService.js';
import { disconnectUser } from './realtimeService.js';
import { lockActorAndTarget } from './staffGuardService.js';

// Orders in progress are deliberately left alone (FR-2f), and listings need no change: the
// live_listings view already requires an active owner (FR-3h).
const ACTIONS = {
  suspend: {
    from: ['active'],
    to: () => 'suspended',
    notification: 'account.suspended',
  },
  ban: {
    from: ['active', 'suspended', 'pending_email_verification'],
    to: () => 'banned',
    notification: 'account.banned',
  },
  reinstate: {
    from: ['suspended', 'banned'],
    // Lifting a ban must not verify an address that was never verified.
    to: (user) => (user.email_verified_at ? 'active' : 'pending_email_verification'),
    notification: 'account.reinstated',
  },
};

// FR-3h, FR-36h. The farmer profile stays, and the listings are not touched: live_listings
// already requires the owner to be a farmer. Runs inside the caller's transaction.
export const withdrawVerification = async (client, { actorId, targetId, reason, ip }) => {
  const { target } = await lockActorAndTarget(client, {
    actorId,
    targetId,
    permission: 'approvals',
  });
  if (!target) {
    throw createHttpError(404, 'User not found', { code: 'USER_NOT_FOUND' });
  }
  if (target.role !== 'farmer') {
    throw createHttpError(409, 'This user is not a verified farmer', { code: 'NOT_A_FARMER' });
  }

  await updateUserRole(client, target.id, 'general_user');
  await insertAuditEntry(client, {
    actorId,
    action: 'user.withdraw_verification',
    entityType: 'user',
    entityId: target.id,
    reason,
    oldValues: { role: target.role },
    newValues: { role: 'general_user' },
    ip,
  });
  await notifyUser(client, {
    userId: target.id,
    type: 'verification.withdrawn',
    params: { reason },
    entityType: 'user',
    entityId: target.id,
  });
  return { id: target.id, role: 'general_user' };
};

// FR-36e, FR-36h. Runs inside the caller's transaction.
export const changeAccountRestriction = async (
  client,
  { action, actorId, targetId, reason, ip },
) => {
  const { target } = await lockActorAndTarget(client, {
    actorId,
    targetId,
    permission: 'user_management',
  });
  if (!target) {
    throw createHttpError(404, 'User not found', { code: 'USER_NOT_FOUND' });
  }
  if (STAFF_ROLES.includes(target.role)) {
    throw createHttpError(409, 'Staff accounts are deactivated instead', { code: 'STAFF_ACCOUNT' });
  }
  const { from, to, notification } = ACTIONS[action];
  if (!from.includes(target.account_status)) {
    throw createHttpError(409, 'The account is not in a state that allows this', {
      code: 'INVALID_ACCOUNT_STATUS',
    });
  }
  const status = to(target);

  await updateAccountStatus(client, target.id, status);
  await insertAccountRestriction(client, { userId: target.id, action, reason, actorId });
  if (action === 'ban') {
    await revokeAllSessions(client, target.id);
    await invalidateAuthTokens(client, target.id, 'email_verify');
    await invalidateAuthTokens(client, target.id, 'password_reset');
  }
  await insertAuditEntry(client, {
    actorId,
    action: `user.${action}`,
    entityType: 'user',
    entityId: target.id,
    reason,
    oldValues: { account_status: target.account_status },
    newValues: { account_status: status },
    ip,
  });
  await notifyUser(client, {
    userId: target.id,
    type: notification,
    params: { reason },
    entityType: 'user',
    entityId: target.id,
  });
  if (action === 'ban') {
    // Registered after the notice, so the banned user still hears why before the socket closes.
    onCommit(client, () => disconnectUser(target.id));
  }
  return { id: target.id, account_status: status };
};
