import createHttpError from 'http-errors';
import { STAFF_INVITE_TTL_SECONDS } from '../config/auth.js';
import { STAFF_ROLES } from '../config/staff.js';
import { findStaffById, insertStaffUser, updateAccountStatus } from '../models/adminUserModel.js';
import { insertAuditEntry } from '../models/auditModel.js';
import { insertAuthToken, invalidateAuthTokens } from '../models/authTokenModel.js';
import {
  deletePermissionsNotIn,
  findPermissionsByUserId,
  insertPermissions,
} from '../models/staffPermissionModel.js';
import { revokeAllSessions } from '../models/userSessionModel.js';
import { createRandomToken, hashToken } from '../utils/tokens.js';
import { lockActorAndTarget } from './staffGuardService.js';

const invalidStatus = () =>
  createHttpError(409, 'The account is not in a state that allows this', {
    code: 'INVALID_ACCOUNT_STATUS',
  });

const lockStaffTarget = async (client, actorId, targetId) => {
  const { target, isSelf } = await lockActorAndTarget(client, {
    actorId,
    targetId,
    permission: 'user_management',
  });
  // An account that is not staff is not found here.
  if (!target || !STAFF_ROLES.includes(target.role)) {
    throw createHttpError(404, 'Staff account not found', { code: 'STAFF_NOT_FOUND' });
  }
  return { target, isSelf };
};

// FR-2d, FR-36f. The password hash is of a random value nobody knows. The account stays pending
// until the emailed link sets a password, which also proves the address. Returns the mail to
// send after COMMIT.
export const createStaffAccount = async (client, { actorId, data, passwordHash, ip }) => {
  const created = await insertStaffUser(client, { ...data, passwordHash });
  if (!created) {
    throw createHttpError(409, 'An account with this email already exists', { code: 'EMAIL_TAKEN' });
  }
  const permissions = [...data.permissions].sort();
  await insertPermissions(client, { userId: created.id, permissions, grantedBy: actorId });

  const token = createRandomToken();
  await insertAuthToken(client, {
    userId: created.id,
    purpose: 'password_reset',
    tokenHash: hashToken(token),
    ttlSeconds: STAFF_INVITE_TTL_SECONDS,
  });
  await insertAuditEntry(client, {
    actorId,
    action: 'staff.create',
    entityType: 'user',
    entityId: created.id,
    newValues: { role: data.role, permissions },
    ip,
  });

  return {
    staff: await findStaffById(client, created.id),
    mail: { to: data.email, kind: 'staff_invite', language: data.preferredLanguage, token },
  };
};

export const replaceStaffPermissions = async (client, { actorId, targetId, permissions, ip }) => {
  const { target, isSelf } = await lockStaffTarget(client, actorId, targetId);
  // Otherwise the last person able to manage staff could remove that ability.
  if (isSelf && !permissions.includes('user_management')) {
    throw createHttpError(409, 'You cannot remove your own user_management permission', {
      code: 'CANNOT_REMOVE_OWN_USER_MANAGEMENT',
    });
  }
  const before = await findPermissionsByUserId(client, target.id);
  await deletePermissionsNotIn(client, target.id, permissions);
  await insertPermissions(client, { userId: target.id, permissions, grantedBy: actorId });
  await insertAuditEntry(client, {
    actorId,
    action: 'staff.permissions_update',
    entityType: 'user',
    entityId: target.id,
    oldValues: { permissions: before },
    newValues: { permissions: [...permissions].sort() },
    ip,
  });
  return findStaffById(client, target.id);
};

const setStaffStatus = async (client, { actorId, target, status, action, reason, ip }) => {
  await updateAccountStatus(client, target.id, status);
  await insertAuditEntry(client, {
    actorId,
    action,
    entityType: 'user',
    entityId: target.id,
    reason,
    oldValues: { account_status: target.account_status },
    newValues: { account_status: status },
    ip,
  });
  return findStaffById(client, target.id);
};

// Permissions are kept, so reactivation restores the same access.
export const deactivateStaffAccount = async (client, { actorId, targetId, reason, ip }) => {
  const { target, isSelf } = await lockStaffTarget(client, actorId, targetId);
  if (isSelf) {
    throw createHttpError(409, 'You cannot deactivate yourself', {
      code: 'CANNOT_DEACTIVATE_SELF',
    });
  }
  if (target.account_status === 'deactivated') {
    throw invalidStatus();
  }
  await revokeAllSessions(client, target.id);
  await invalidateAuthTokens(client, target.id, 'email_verify');
  await invalidateAuthTokens(client, target.id, 'password_reset');
  return setStaffStatus(client, {
    actorId,
    target,
    status: 'deactivated',
    action: 'staff.deactivate',
    reason,
    ip,
  });
};

export const reactivateStaffAccount = async (client, { actorId, targetId, reason, ip }) => {
  const { target } = await lockStaffTarget(client, actorId, targetId);
  if (target.account_status !== 'deactivated') {
    throw invalidStatus();
  }
  return setStaffStatus(client, {
    actorId,
    target,
    status: target.email_verified_at ? 'active' : 'pending_email_verification',
    action: 'staff.reactivate',
    reason,
    ip,
  });
};
