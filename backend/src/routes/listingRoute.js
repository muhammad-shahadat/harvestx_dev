import { Router } from 'express';
import {
  handleAdjustStock,
  handleArchiveListing,
  handleCreateListing,
  handleListStockMovements,
  handlePauseListing,
  handleResumeListing,
  handleUpdateListing,
  handleUpdateListingContent,
} from '../controllers/listingController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireActiveAccount, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import {
  createListingValidator,
  listingIdValidator,
  stockAdjustmentValidator,
  stockMovementsValidator,
  updateListingContentValidator,
  updateListingValidator,
} from '../validators/listingValidator.js';

// noStore is set per route: public reads will share this path later.
const listingRoute = Router();

// FR-8a: creating and editing need a verified farmer. FR-2e: and an account that is not suspended.
const asActiveFarmer = [noStore, authenticate, requireRole('farmer'), requireActiveAccount];
// Hiding one's own listing and reading its history only need ownership, checked in the query.
const asOwner = [noStore, authenticate];

listingRoute.post('/', asActiveFarmer, createListingValidator, validate, handleCreateListing);
listingRoute.patch('/:id', asActiveFarmer, updateListingValidator, validate, handleUpdateListing);
listingRoute.patch(
  '/:id/content',
  asActiveFarmer,
  updateListingContentValidator,
  validate,
  handleUpdateListingContent,
);
listingRoute.post('/:id/pause', asOwner, listingIdValidator, validate, handlePauseListing);
listingRoute.post('/:id/resume', asActiveFarmer, listingIdValidator, validate, handleResumeListing);
listingRoute.post('/:id/archive', asOwner, listingIdValidator, validate, handleArchiveListing);
listingRoute.post(
  '/:id/stock-adjustments',
  asActiveFarmer,
  stockAdjustmentValidator,
  validate,
  handleAdjustStock,
);
listingRoute.get(
  '/:id/stock-movements',
  asOwner,
  stockMovementsValidator,
  validate,
  handleListStockMovements,
);

export default listingRoute;
