import { Router } from 'express';
import { handleListAuditEntries } from '../controllers/auditController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import { listAuditEntriesValidator } from '../validators/auditValidator.js';

const auditRoute = Router();

auditRoute.use(noStore);

auditRoute.get(
  '/',
  authenticate,
  requireRole('admin'),
  requirePermission('audit_view'),
  listAuditEntriesValidator,
  validate,
  handleListAuditEntries,
);

export default auditRoute;
