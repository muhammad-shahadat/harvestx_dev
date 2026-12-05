import { Router } from 'express';
import {
  handleGetLiveListing,
  handleSearchListings,
} from '../controllers/listingBrowseController.js';
import {
  handleAdjustStock,
  handleArchiveListing,
  handleCreateListing,
  handleListStockMovements,
  handlePauseListing,
  handleResumeListing,
  handleSubmitListing,
  handleUpdateListing,
  handleUpdateListingContent,
} from '../controllers/listingController.js';
import {
  handleDeletePhoto,
  handleRecheckPhoto,
  handleReorderPhotos,
  handleSendPhotoToReview,
  handleUploadPhoto,
} from '../controllers/listingPhotoController.js';
import { handleCheckDelivery } from '../controllers/orderController.js';
import { handleGetListingAggregation } from '../controllers/aggregationController.js';
import { LISTING_PHOTO_FIELDS } from '../config/listings.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireActiveAccount, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { photoRecheckLimiter, photoUploadLimiter } from '../middlewares/rateLimit.js';
import { uploadImages } from '../middlewares/upload.js';
import { validate } from '../middlewares/validate.js';
import { searchListingsValidator } from '../validators/listingBrowseValidator.js';
import { deliveryCheckValidator } from '../validators/orderValidator.js';
import {
  listingPhotoIdValidator,
  photoOrderValidator,
  uploadPhotoValidator,
} from '../validators/listingPhotoValidator.js';
import {
  createListingValidator,
  listingIdValidator,
  stockAdjustmentValidator,
  stockMovementsValidator,
  updateListingContentValidator,
  updateListingValidator,
} from '../validators/listingValidator.js';

// noStore is set per route: the reads open to every logged-in user share this path.
const listingRoute = Router();

// FR-8a: creating and editing need a verified farmer. FR-2e: and an account that is not suspended.
const asActiveFarmer = [noStore, authenticate, requireRole('farmer'), requireActiveAccount];
// Hiding one's own listing and reading its history only need ownership, checked in the query.
const asOwner = [noStore, authenticate];

// FR-5e, FR-6, FR-7: any logged-in role.
listingRoute.get('/', authenticate, searchListingsValidator, validate, handleSearchListings);
listingRoute.get('/:id', authenticate, listingIdValidator, validate, handleGetLiveListing);
// FR-26b: a buyer learns before ordering whether this listing reaches one of their addresses.
listingRoute.get(
  '/:id/delivery-check',
  noStore,
  authenticate,
  requireRole('buyer'),
  deliveryCheckValidator,
  validate,
  handleCheckDelivery,
);

// FR-18a: the district total this listing's orders count toward. Totals only.
listingRoute.get(
  '/:id/aggregation',
  authenticate,
  requireRole('buyer'),
  listingIdValidator,
  validate,
  handleGetListingAggregation,
);

listingRoute.post('/', asActiveFarmer, createListingValidator, validate, handleCreateListing);
listingRoute.patch('/:id', asActiveFarmer, updateListingValidator, validate, handleUpdateListing);
listingRoute.patch(
  '/:id/content',
  asActiveFarmer,
  updateListingContentValidator,
  validate,
  handleUpdateListingContent,
);
listingRoute.post(
  '/:id/photos',
  asActiveFarmer,
  photoUploadLimiter,
  uploadImages(LISTING_PHOTO_FIELDS),
  uploadPhotoValidator,
  validate,
  handleUploadPhoto,
);
listingRoute.put('/:id/photos/order', asOwner, photoOrderValidator, validate, handleReorderPhotos);
listingRoute.post(
  '/:id/photos/:photo_id/recheck',
  asActiveFarmer,
  photoRecheckLimiter,
  listingPhotoIdValidator,
  validate,
  handleRecheckPhoto,
);
listingRoute.post(
  '/:id/photos/:photo_id/send-to-review',
  asOwner,
  listingPhotoIdValidator,
  validate,
  handleSendPhotoToReview,
);
listingRoute.delete(
  '/:id/photos/:photo_id',
  asOwner,
  listingPhotoIdValidator,
  validate,
  handleDeletePhoto,
);
listingRoute.post('/:id/submit', asActiveFarmer, listingIdValidator, validate, handleSubmitListing);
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
