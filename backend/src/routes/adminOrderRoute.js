import { Router } from 'express';
import {
  handleAdminCancelOrder,
  handleGetAdminOrder,
  handleListAdminOrders,
} from '../controllers/adminOrderController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireAnyPermission, requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import {
  adminCancelOrderValidator,
  listAdminOrdersValidator,
  orderIdValidator,
} from '../validators/orderValidator.js';

// FR-2f, FR-36e: order oversight. Every duty that acts on orders may read them; the detail holds
// contact details (FR-1f), so it is never cached.
const adminOrderRoute = Router();

adminOrderRoute.use(
  noStore,
  authenticate,
  requireRole('admin'),
  requireAnyPermission('user_management', 'refunds', 'payouts', 'reconciliation', 'reports'),
);

adminOrderRoute.get('/', listAdminOrdersValidator, validate, handleListAdminOrders);
adminOrderRoute.get('/:id', orderIdValidator, validate, handleGetAdminOrder);

// FR-36e: cancelling a restricted user's order is part of user management.
adminOrderRoute.post(
  '/:id/cancel',
  requirePermission('user_management'),
  adminCancelOrderValidator,
  validate,
  handleAdminCancelOrder,
);

export default adminOrderRoute;
