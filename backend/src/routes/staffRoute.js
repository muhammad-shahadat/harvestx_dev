import { Router } from 'express';
import {
  handleCreateStaff,
  handleDeactivateStaff,
  handleListStaff,
  handleReactivateStaff,
  handleReplacePermissions,
} from '../controllers/staffController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import {
  createStaffValidator,
  listStaffValidator,
  staffPermissionsValidator,
  staffStatusValidator,
} from '../validators/staffValidator.js';

const staffRoute = Router();
const guards = [authenticate, requireRole('admin'), requirePermission('user_management')];

staffRoute.use(noStore);

staffRoute.get('/', guards, listStaffValidator, validate, handleListStaff);
staffRoute.post('/', guards, createStaffValidator, validate, handleCreateStaff);
staffRoute.put(
  '/:id/permissions',
  guards,
  staffPermissionsValidator,
  validate,
  handleReplacePermissions,
);
staffRoute.post('/:id/deactivate', guards, staffStatusValidator, validate, handleDeactivateStaff);
staffRoute.post('/:id/reactivate', guards, staffStatusValidator, validate, handleReactivateStaff);

export default staffRoute;
