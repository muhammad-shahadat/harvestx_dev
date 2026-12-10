import { Router } from 'express';
import {
  handleGetOrderContacts,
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
  orderContactsValidator,
} from '../validators/logisticsOrderValidator.js';

// FR-1f, FR-26c, FR-35d: operations staff (an administrator or logistics operator holding
// `logistics`) price and schedule orders, see which paid orders wait for a run and reach the two
// parties. The rows hold addresses and mobile numbers, so they are never cached.
const logisticsOrderRoute = Router();

logisticsOrderRoute.use(
  noStore,
  authenticate,
  requireRole('admin', 'logistics_operator'),
  requirePermission('logistics'),
);

logisticsOrderRoute.get('/', listLogisticsOrdersValidator, validate, handleListLogisticsOrders);
logisticsOrderRoute.get('/:id/contacts', orderContactsValidator, validate, handleGetOrderContacts);
logisticsOrderRoute.put('/:id/delivery-plan', deliveryPlanValidator, validate, handleSetDeliveryPlan);

export default logisticsOrderRoute;
