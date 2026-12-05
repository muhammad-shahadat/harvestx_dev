import { onCommit } from '../config/db.js';
import { insertNotification } from '../models/notificationModel.js';
import { findActiveStaffIdsWithPermission } from '../models/staffPermissionModel.js';
import { emitToUser } from './realtimeService.js';

// FR-37a. The row is written in the caller's transaction; the live copy goes out only after
// COMMIT, so a client is never told about a change that was rolled back (API_PLAN §14).
export const notifyUser = async (client, notification) => {
  const row = await insertNotification(client, notification);
  const { user_id: userId, ...payload } = row;
  onCommit(client, () => emitToUser(userId, 'notification.created', payload));
  return row;
};

// FR-37a, FR-17c: one notice for each active staff member holding `permission`.
export const notifyStaff = async (client, permission, notification) => {
  for (const userId of await findActiveStaffIdsWithPermission(client, permission)) {
    await notifyUser(client, { ...notification, userId });
  }
};
