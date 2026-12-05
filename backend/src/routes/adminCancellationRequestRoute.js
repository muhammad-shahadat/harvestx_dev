import { Router } from 'express';
import {
  handleApproveCancellationRequest,
  handleListCancellationRequests,
  handleRejectCancellationRequest,
} from '../controllers/cancellationRequestController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import {
  approveCancellationRequestValidator,
  listCancellationRequestsValidator,
  rejectCancellationRequestValidator,
} from '../validators/refundValidator.js';

// FR-22c: administrators holding `refunds` decide cancellations after payment.
const adminCancellationRequestRoute = Router();

adminCancellationRequestRoute.use(
  noStore,
  authenticate,
  requireRole('admin'),
  requirePermission('refunds'),
);

adminCancellationRequestRoute.get(
  '/',
  listCancellationRequestsValidator,
  validate,
  handleListCancellationRequests,
);
adminCancellationRequestRoute.post(
  '/:id/approve',
  approveCancellationRequestValidator,
  validate,
  handleApproveCancellationRequest,
);
adminCancellationRequestRoute.post(
  '/:id/reject',
  rejectCancellationRequestValidator,
  validate,
  handleRejectCancellationRequest,
);

export default adminCancellationRequestRoute;
