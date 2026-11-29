import createHttpError from 'http-errors';
import { lockUsersByIds } from '../models/adminUserModel.js';
import { findPermissionsByUserId } from '../models/staffPermissionModel.js';

// The route guards ran before this transaction. Two administrators deactivating each other at
// the same moment would both pass them, so the actor is checked again with both rows locked.
export const lockActorAndTarget = async (client, { actorId, targetId, permission }) => {
  const id = targetId.toLowerCase();
  const rows = await lockUsersByIds(client, [actorId, id]);
  const actor = rows.find((row) => row.id === actorId);
  const permissions = await findPermissionsByUserId(client, actorId);

  if (
    actor?.role !== 'admin' ||
    actor.account_status !== 'active' ||
    !permissions.includes(permission)
  ) {
    throw createHttpError(403, 'You may not do this', { code: 'FORBIDDEN' });
  }
  return { target: rows.find((row) => row.id === id) ?? null, isSelf: id === actorId };
};
