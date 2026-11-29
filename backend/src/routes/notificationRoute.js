import { Router } from 'express';
import {
  handleListNotifications,
  handleReadAllNotifications,
  handleReadNotification,
  handleUnreadCount,
} from '../controllers/notificationController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import {
  listNotificationsValidator,
  notificationIdValidator,
} from '../validators/notificationValidator.js';

const notificationRoute = Router();

notificationRoute.use(noStore);

notificationRoute.get(
  '/',
  authenticate,
  listNotificationsValidator,
  validate,
  handleListNotifications,
);
notificationRoute.get('/unread-count', authenticate, handleUnreadCount);
notificationRoute.post('/read-all', authenticate, handleReadAllNotifications);
notificationRoute.post(
  '/:id/read',
  authenticate,
  notificationIdValidator,
  validate,
  handleReadNotification,
);

export default notificationRoute;
