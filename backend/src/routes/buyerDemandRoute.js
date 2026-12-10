import { Router } from 'express';
import { handleListOwnDemandRequests } from '../controllers/demandRequestController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import { listOwnDemandValidator } from '../validators/demandRequestValidator.js';

// FR-35b, FR-41d. Mounted at /buyers/me.
const buyerDemandRoute = Router();

buyerDemandRoute.get(
  '/demand-requests',
  noStore,
  authenticate,
  requireRole('buyer'),
  listOwnDemandValidator,
  validate,
  handleListOwnDemandRequests,
);

export default buyerDemandRoute;
