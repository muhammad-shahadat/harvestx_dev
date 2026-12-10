import { Router } from 'express';
import { handleListOwnOffers } from '../controllers/demandOfferController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import { listOwnDemandValidator } from '../validators/demandRequestValidator.js';

// FR-35a, FR-41f. Mounted at /farmers/me beside other routers, so the guards sit on the route.
const farmerDemandRoute = Router();

farmerDemandRoute.get(
  '/demand-offers',
  noStore,
  authenticate,
  requireRole('farmer'),
  listOwnDemandValidator,
  validate,
  handleListOwnOffers,
);

export default farmerDemandRoute;
