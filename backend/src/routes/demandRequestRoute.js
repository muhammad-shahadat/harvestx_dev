import { Router } from 'express';
import { handleCreateOffer } from '../controllers/demandOfferController.js';
import {
  handleCloseDemandRequest,
  handleCreateDemandRequest,
  handleGetDemandRequest,
  handleListOffersOnRequest,
  handleListOpenDemandRequests,
} from '../controllers/demandRequestController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireActiveAccount, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { demandOfferLimiter, demandRequestLimiter } from '../middlewares/rateLimit.js';
import { validate } from '../middlewares/validate.js';
import { createOfferValidator } from '../validators/demandOfferValidator.js';
import {
  createDemandRequestValidator,
  demandIdValidator,
  demandOffersValidator,
  listOpenDemandRequestsValidator,
} from '../validators/demandRequestValidator.js';

// FR-41. Owner rows are matched by the model queries; anyone else gets 404.
const demandRequestRoute = Router();

demandRequestRoute.use(noStore, authenticate);

// FR-4d, FR-2e.
demandRequestRoute.post(
  '/',
  requireRole('buyer'),
  requireActiveAccount,
  demandRequestLimiter,
  createDemandRequestValidator,
  validate,
  handleCreateDemandRequest,
);
demandRequestRoute.get(
  '/',
  requireRole('farmer'),
  listOpenDemandRequestsValidator,
  validate,
  handleListOpenDemandRequests,
);
demandRequestRoute.get(
  '/:id',
  requireRole('farmer', 'buyer'),
  demandIdValidator,
  validate,
  handleGetDemandRequest,
);
demandRequestRoute.post(
  '/:id/close',
  requireRole('buyer'),
  demandIdValidator,
  validate,
  handleCloseDemandRequest,
);
demandRequestRoute.post(
  '/:id/offers',
  requireRole('farmer'),
  requireActiveAccount,
  demandOfferLimiter,
  createOfferValidator,
  validate,
  handleCreateOffer,
);
// FR-41f: other farmers do not see a request's offers.
demandRequestRoute.get(
  '/:id/offers',
  requireRole('buyer'),
  demandOffersValidator,
  validate,
  handleListOffersOnRequest,
);

export default demandRequestRoute;
