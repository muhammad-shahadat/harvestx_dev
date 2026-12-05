import { Router } from 'express';
import { handleGetAdminOrder, handleListAdminOrders } from '../controllers/adminOrderController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireAnyPermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import { listAdminOrdersValidator, orderIdValidator } from '../validators/orderValidator.js';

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

export default adminOrderRoute;
