import { Router } from 'express';
import { handleClosePool, handleListPools } from '../controllers/aggregationController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import { closePoolValidator, listPoolsValidator } from '../validators/aggregationValidator.js';

// FR-17c, FR-17f: operations staff (an administrator or logistics operator holding `logistics`)
// follow the district totals and close a pool when its run is dispatched.
const logisticsAggregationRoute = Router();

logisticsAggregationRoute.use(
  authenticate,
  requireRole('admin', 'logistics_operator'),
  requirePermission('logistics'),
);

logisticsAggregationRoute.get('/', listPoolsValidator, validate, handleListPools);
logisticsAggregationRoute.post('/:id/close', closePoolValidator, validate, handleClosePool);

export default logisticsAggregationRoute;
