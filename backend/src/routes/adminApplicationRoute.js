import { Router } from 'express';
import {
  handleApproveApplication,
  handleGetApplication,
  handleGetApplicationDocument,
  handleListApplications,
  handleRejectApplication,
  handleRequestCorrection,
} from '../controllers/adminApplicationController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import {
  applicationDocumentValidator,
  applicationIdValidator,
  applicationReasonValidator,
  listApplicationsValidator,
} from '../validators/applicationValidator.js';

const adminApplicationRoute = Router();
const guards = [authenticate, requireRole('admin'), requirePermission('approvals')];
const byId = [guards, applicationIdValidator, validate];
const withReason = [guards, applicationReasonValidator, validate];

adminApplicationRoute.use(noStore);

adminApplicationRoute.get('/', guards, listApplicationsValidator, validate, handleListApplications);
adminApplicationRoute.get('/:id', byId, handleGetApplication);
adminApplicationRoute.get(
  '/:id/documents/:attachment_id',
  guards,
  applicationDocumentValidator,
  validate,
  handleGetApplicationDocument,
);
adminApplicationRoute.post('/:id/approve', byId, handleApproveApplication);
adminApplicationRoute.post('/:id/reject', withReason, handleRejectApplication);
adminApplicationRoute.post('/:id/request-correction', withReason, handleRequestCorrection);

export default adminApplicationRoute;
