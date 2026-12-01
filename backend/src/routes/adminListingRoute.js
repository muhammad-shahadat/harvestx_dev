import { Router } from 'express';
import {
  handleApproveRevision,
  handleDecidePhoto,
  handleGetListingForReview,
  handleListFlaggedImages,
  handleListListingsForReview,
  handleRejectRevision,
  handleRemoveListing,
  handleRequestRevisionChanges,
} from '../controllers/adminListingController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import {
  flaggedImagesValidator,
  photoDecisionValidator,
  reviewIdValidator,
  reviewListingsValidator,
  reviewReasonValidator,
} from '../validators/adminListingValidator.js';

// Mounted at /admin beside other routers, so the guards sit on each route, not on the router.
const adminListingRoute = Router();
const guards = [noStore, authenticate, requireRole('admin'), requirePermission('listing_moderation')];
const byId = [guards, reviewIdValidator, validate];
const withReason = [guards, reviewReasonValidator, validate];

adminListingRoute.get(
  '/listings',
  guards,
  reviewListingsValidator,
  validate,
  handleListListingsForReview,
);
adminListingRoute.get('/listings/:id', byId, handleGetListingForReview);
adminListingRoute.post('/listings/:id/remove', withReason, handleRemoveListing);
adminListingRoute.post('/listing-revisions/:id/approve', byId, handleApproveRevision);
adminListingRoute.post('/listing-revisions/:id/reject', withReason, handleRejectRevision);
adminListingRoute.post(
  '/listing-revisions/:id/request-changes',
  withReason,
  handleRequestRevisionChanges,
);
adminListingRoute.get(
  '/flagged-images',
  guards,
  flaggedImagesValidator,
  validate,
  handleListFlaggedImages,
);
adminListingRoute.post(
  '/listing-photos/:id/decision',
  guards,
  photoDecisionValidator,
  validate,
  handleDecidePhoto,
);

export default adminListingRoute;
