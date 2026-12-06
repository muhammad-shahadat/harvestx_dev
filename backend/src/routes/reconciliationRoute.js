import { Router } from 'express';
import {
  handleCreateReconciliationItem,
  handleListReconciliationItems,
  handleResolveReconciliationItem,
} from '../controllers/reconciliationController.js';
import { RECONCILIATION_PERMISSION } from '../config/reconciliation.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import {
  createReconciliationValidator,
  listReconciliationValidator,
  resolveReconciliationValidator,
} from '../validators/reconciliationValidator.js';

// FR-35c, FR-38c, FR-36h: administrators holding `reconciliation`.
const reconciliationRoute = Router();

reconciliationRoute.use(
  noStore,
  authenticate,
  requireRole('admin'),
  requirePermission(RECONCILIATION_PERMISSION),
);

reconciliationRoute.get('/', listReconciliationValidator, validate, handleListReconciliationItems);
reconciliationRoute.post('/', createReconciliationValidator, validate, handleCreateReconciliationItem);
reconciliationRoute.post(
  '/:id/resolve',
  resolveReconciliationValidator,
  validate,
  handleResolveReconciliationItem,
);

export default reconciliationRoute;
