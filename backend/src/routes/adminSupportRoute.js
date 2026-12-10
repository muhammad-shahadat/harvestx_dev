import { Router } from 'express';
import {
  handleListSupportQueue,
  handleUpdateSupportRequest,
} from '../controllers/supportController.js';
import { SUPPORT_STAFF_PERMISSION } from '../config/support.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import {
  listSupportQueueValidator,
  updateSupportRequestValidator,
} from '../validators/supportValidator.js';

// FR-37d: the queue of administrators holding `reports`.
const adminSupportRoute = Router();

adminSupportRoute.use(
  noStore,
  authenticate,
  requireRole('admin'),
  requirePermission(SUPPORT_STAFF_PERMISSION),
);

adminSupportRoute.get('/', listSupportQueueValidator, validate, handleListSupportQueue);
adminSupportRoute.patch('/:id', updateSupportRequestValidator, validate, handleUpdateSupportRequest);

export default adminSupportRoute;
