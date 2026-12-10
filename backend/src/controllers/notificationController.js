import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import {
  countUnreadNotifications,
  findNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../models/notificationModel.js';
import { successResponse } from '../utils/response.js';

const DEFAULT_LIMIT = 20;

export const handleListNotifications = async (req, res) => {
  const { cursor = null, limit = DEFAULT_LIMIT } = matchedData(req);
  // One extra row tells whether there is a next page.
  const rows = await withTx((client) =>
    findNotifications(client, req.user.id, { cursor, limit: limit + 1 }),
  );
  const items = rows.slice(0, limit);
  successResponse(res, {
    payload: { items, next_cursor: rows.length > limit ? items.at(-1).id : null },
  });
};

export const handleUnreadCount = async (req, res) => {
  const total = await withTx((client) => countUnreadNotifications(client, req.user.id));
  successResponse(res, { payload: { unread_count: total } });
};

export const handleReadNotification = async (req, res) => {
  const { id } = matchedData(req);
  const notification = await withTx((client) => markNotificationRead(client, req.user.id, id));
  if (!notification) {
    throw createHttpError(404, 'Notification not found', { code: 'NOTIFICATION_NOT_FOUND' });
  }
  successResponse(res, { message: 'Marked as read', payload: notification });
};

export const handleReadAllNotifications = async (req, res) => {
  const updated = await withTx((client) => markAllNotificationsRead(client, req.user.id));
  successResponse(res, { message: 'All marked as read', payload: { updated } });
};
