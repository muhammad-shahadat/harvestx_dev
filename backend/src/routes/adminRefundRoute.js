import { Router } from 'express';
import {
  handleApproveRefund,
  handleCreateRefund,
  handleListRefunds,
  handleProcessRefund,
} from '../controllers/refundController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import {
  approveRefundValidator,
  createRefundValidator,
  listRefundsValidator,
  refundIdValidator,
} from '../validators/refundValidator.js';

// FR-25, FR-35c, FR-36h: administrators holding `refunds`.
const adminRefundRoute = Router();

adminRefundRoute.use(noStore, authenticate, requireRole('admin'), requirePermission('refunds'));

adminRefundRoute.get('/', listRefundsValidator, validate, handleListRefunds);
adminRefundRoute.post('/', createRefundValidator, validate, handleCreateRefund);
adminRefundRoute.post('/:id/approve', approveRefundValidator, validate, handleApproveRefund);
adminRefundRoute.post('/:id/process', refundIdValidator, validate, handleProcessRefund);

export default adminRefundRoute;
