import { Router } from 'express';
import {
  handleGetReport,
  handleListMaskingEvents,
  handleListReports,
  handleReadTranscript,
  handleResolveReport,
  handleStartReportReview,
} from '../controllers/adminReportController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import {
  listMaskingEventsValidator,
  listReportsValidator,
  reportIdValidator,
  resolveReportValidator,
  transcriptAccessValidator,
} from '../validators/reportValidator.js';

// FR-36c, FR-14e, FR-13f. Mounted at /admin.
const adminReportRoute = Router();

const guards = [noStore, authenticate, requireRole('admin'), requirePermission('reports')];

adminReportRoute.get('/reports', guards, listReportsValidator, validate, handleListReports);
adminReportRoute.get('/reports/:id', guards, reportIdValidator, validate, handleGetReport);
adminReportRoute.post(
  '/reports/:id/start-review',
  guards,
  reportIdValidator,
  validate,
  handleStartReportReview,
);
adminReportRoute.post(
  '/reports/:id/resolve',
  guards,
  resolveReportValidator,
  validate,
  handleResolveReport,
);
adminReportRoute.get(
  '/masking-events',
  guards,
  listMaskingEventsValidator,
  validate,
  handleListMaskingEvents,
);
adminReportRoute.post(
  '/conversations/:id/transcript-accesses',
  guards,
  transcriptAccessValidator,
  validate,
  handleReadTranscript,
);

export default adminReportRoute;
