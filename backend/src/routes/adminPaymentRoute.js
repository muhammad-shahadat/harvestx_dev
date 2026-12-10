import { Router } from 'express';
import {
  handleListLatePayments,
  handleReinstatePayment,
} from '../controllers/adminPaymentController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import {
  latePaymentsValidator,
  reinstatePaymentValidator,
} from '../validators/paymentValidator.js';

// FR-24d, FR-35c, FR-36h. Mounted at /admin beside other routers, so the guards sit on each route.
const adminPaymentRoute = Router();
const guards = [noStore, authenticate, requireRole('admin'), requirePermission('refunds')];

adminPaymentRoute.get(
  '/late-payments',
  guards,
  latePaymentsValidator,
  validate,
  handleListLatePayments,
);
adminPaymentRoute.post(
  '/payments/:id/reinstate',
  guards,
  reinstatePaymentValidator,
  validate,
  handleReinstatePayment,
);

export default adminPaymentRoute;
