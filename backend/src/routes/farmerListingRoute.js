import { Router } from 'express';
import { handleGetMyListing, handleListMyListings } from '../controllers/listingController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import { listingIdValidator, listListingsValidator } from '../validators/listingValidator.js';

const farmerListingRoute = Router();

farmerListingRoute.use(noStore);

farmerListingRoute.get(
  '/',
  authenticate,
  requireRole('farmer'),
  listListingsValidator,
  validate,
  handleListMyListings,
);
farmerListingRoute.get('/:id', authenticate, listingIdValidator, validate, handleGetMyListing);

export default farmerListingRoute;
