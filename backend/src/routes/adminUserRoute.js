import { Router } from 'express';
import {
  handleBanUser,
  handleGetUser,
  handleListUsers,
  handleReinstateUser,
  handleSuspendUser,
} from '../controllers/adminUserController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import {
  listUsersValidator,
  restrictionValidator,
  userIdValidator,
} from '../validators/adminUserValidator.js';

const adminUserRoute = Router();
const guards = [authenticate, requireRole('admin'), requirePermission('user_management')];

adminUserRoute.use(noStore);

adminUserRoute.get('/', guards, listUsersValidator, validate, handleListUsers);
adminUserRoute.get('/:id', guards, userIdValidator, validate, handleGetUser);
adminUserRoute.post('/:id/suspend', guards, restrictionValidator, validate, handleSuspendUser);
adminUserRoute.post('/:id/ban', guards, restrictionValidator, validate, handleBanUser);
adminUserRoute.post('/:id/reinstate', guards, restrictionValidator, validate, handleReinstateUser);

export default adminUserRoute;
