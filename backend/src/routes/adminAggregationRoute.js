import { Router } from 'express';
import {
  handleDeactivateThreshold,
  handleListThresholds,
  handleSetThreshold,
} from '../controllers/aggregationController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import {
  deactivateThresholdValidator,
  listThresholdsValidator,
  setThresholdValidator,
} from '../validators/aggregationValidator.js';

// FR-16, decision 2: thresholds are business settings, so administrators with `settings` keep them.
const adminAggregationRoute = Router();

adminAggregationRoute.use(authenticate, requireRole('admin'), requirePermission('settings'));

adminAggregationRoute.get('/', listThresholdsValidator, validate, handleListThresholds);
adminAggregationRoute.post('/', setThresholdValidator, validate, handleSetThreshold);
adminAggregationRoute.post(
  '/:id/deactivate',
  deactivateThresholdValidator,
  validate,
  handleDeactivateThreshold,
);

export default adminAggregationRoute;
