import { Router } from 'express';
import { exportHandler } from '../controllers/reportExportController.js';
import { RECONCILIATION_PERMISSION } from '../config/reconciliation.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import { REPORT_NAMES } from '../models/reportExportModel.js';
import { exportValidator } from '../validators/reportExportValidator.js';

// FR-38d: administrators holding `reconciliation`.
const reportExportRoute = Router();

reportExportRoute.use(
  noStore,
  authenticate,
  requireRole('admin'),
  requirePermission(RECONCILIATION_PERMISSION),
);

for (const name of REPORT_NAMES) {
  reportExportRoute.get(`/${name}`, exportValidator, validate, exportHandler(name));
}

export default reportExportRoute;
