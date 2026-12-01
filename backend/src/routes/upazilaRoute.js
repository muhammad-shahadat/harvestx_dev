import { Router } from 'express';
import { handleListUpazilaListings } from '../controllers/listingBrowseController.js';
import { handleListRetailPrices } from '../controllers/priceEntryController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { validate } from '../middlewares/validate.js';
import { upazilaListValidator } from '../validators/listingBrowseValidator.js';

// FR-5c to FR-5e: every logged-in role may browse an upazila.
const upazilaRoute = Router();

upazilaRoute.get(
  '/:id/listings',
  authenticate,
  upazilaListValidator,
  validate,
  handleListUpazilaListings,
);
upazilaRoute.get(
  '/:id/retail-prices',
  authenticate,
  upazilaListValidator,
  validate,
  handleListRetailPrices,
);

export default upazilaRoute;
