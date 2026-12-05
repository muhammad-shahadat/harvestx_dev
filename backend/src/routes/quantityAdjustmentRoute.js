import { Router } from 'express';
import {
  handleApproveQuantityAdjustment,
  handleDeclineQuantityAdjustment,
} from '../controllers/quantityAdjustmentController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import { quantityAdjustmentIdValidator } from '../validators/quantityAdjustmentValidator.js';

// FR-28e, decision 5: the order's buyer decides. No role or active-account guard: like paying, this
// continues an order already in progress (FR-36e). The model matches the order's buyer; anyone
// else, the farmer included, gets 404.
const quantityAdjustmentRoute = Router();

quantityAdjustmentRoute.use(noStore, authenticate);

quantityAdjustmentRoute.post(
  '/:id/approve',
  quantityAdjustmentIdValidator,
  validate,
  handleApproveQuantityAdjustment,
);
quantityAdjustmentRoute.post(
  '/:id/decline',
  quantityAdjustmentIdValidator,
  validate,
  handleDeclineQuantityAdjustment,
);

export default quantityAdjustmentRoute;
