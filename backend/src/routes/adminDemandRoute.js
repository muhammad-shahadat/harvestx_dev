import { Router } from 'express';
import { handleRemoveOffer } from '../controllers/demandOfferController.js';
import { handleRemoveDemandRequest } from '../controllers/demandRequestController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import { removeDemandValidator } from '../validators/demandRequestValidator.js';

// FR-41i. Mounted at /admin beside other routers, so the guards sit on each route.
const adminDemandRoute = Router();

const removal = [
  noStore,
  authenticate,
  requireRole('admin'),
  requirePermission('listing_moderation'),
  removeDemandValidator,
  validate,
];

adminDemandRoute.post('/demand-requests/:id/remove', removal, handleRemoveDemandRequest);
adminDemandRoute.post('/demand-offers/:id/remove', removal, handleRemoveOffer);

export default adminDemandRoute;
