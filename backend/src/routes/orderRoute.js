import { Router } from 'express';
import {
  handleCreateOrder,
  handleGetOrder,
  handleGetOrderHistory,
  handleGetOrderPolicies,
  handleListOrders,
} from '../controllers/orderController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireActiveAccount, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { orderCreateLimiter } from '../middlewares/rateLimit.js';
import { validate } from '../middlewares/validate.js';
import {
  createOrderValidator,
  listOrdersValidator,
  orderHistoryValidator,
  orderIdValidator,
} from '../validators/orderValidator.js';

// Orders are private (FR-40g). The reads have no role guard on purpose: a farmer whose
// verification was withdrawn still follows their orders (FR-3h, decision 19). The model queries
// return only the caller's own orders; anyone else gets 404.
const orderRoute = Router();

orderRoute.use(noStore, authenticate);

// FR-19a, FR-4d, FR-2e: only active, approved buyers order.
orderRoute.post(
  '/',
  requireRole('buyer'),
  requireActiveAccount,
  orderCreateLimiter,
  createOrderValidator,
  validate,
  handleCreateOrder,
);
orderRoute.get('/', listOrdersValidator, validate, handleListOrders);
orderRoute.get('/:id', orderIdValidator, validate, handleGetOrder);
orderRoute.get('/:id/history', orderHistoryValidator, validate, handleGetOrderHistory);
orderRoute.get('/:id/policies', orderIdValidator, validate, handleGetOrderPolicies);

export default orderRoute;
