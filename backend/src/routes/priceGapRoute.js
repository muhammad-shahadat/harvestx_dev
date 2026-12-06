import { Router } from 'express';
import { handleGetCropPriceGap, handleListPriceGaps } from '../controllers/priceGapController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { validate } from '../middlewares/validate.js';
import { cropPriceGapValidator, listPriceGapsValidator } from '../validators/priceGapValidator.js';

// Mounted at the API root, so authentication is per route: unknown paths must stay 404.
const priceGapRoute = Router();

// FR-42i: every logged-in user, whatever their role.
priceGapRoute.get('/price-gaps', authenticate, listPriceGapsValidator, validate, handleListPriceGaps);
priceGapRoute.get(
  '/crops/:id/price-gap',
  authenticate,
  cropPriceGapValidator,
  validate,
  handleGetCropPriceGap,
);

export default priceGapRoute;
