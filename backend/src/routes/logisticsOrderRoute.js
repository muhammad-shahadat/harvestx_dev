import { Router } from 'express';
import {
  handleListLogisticsOrders,
  handleSetDeliveryPlan,
} from '../controllers/logisticsOrderController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import {
  deliveryPlanValidator,
  listLogisticsOrdersValidator,
} from '../validators/logisticsOrderValidator.js';

// FR-26c, FR-35d: operations staff (an administrator or logistics operator holding `logistics`)
// price and schedule orders and see which paid orders wait for a run. The rows hold delivery
// addresses, so they are never cached.
const logisticsOrderRoute = Router();

logisticsOrderRoute.use(
  noStore,
  authenticate,
  requireRole('admin', 'logistics_operator'),
  requirePermission('logistics'),
);

logisticsOrderRoute.get('/', listLogisticsOrdersValidator, validate, handleListLogisticsOrders);
logisticsOrderRoute.put('/:id/delivery-plan', deliveryPlanValidator, validate, handleSetDeliveryPlan);

export default logisticsOrderRoute;
