import { Router } from 'express';
import { BUYER_DOCUMENTS, FARMER_DOCUMENTS } from '../config/applications.js';
import {
  handleListOwnApplications,
  handleSubmitBuyerApplication,
  handleSubmitFarmerApplication,
} from '../controllers/applicationController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireActiveAccount, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { applicationLimiter } from '../middlewares/rateLimit.js';
import { uploadImages } from '../middlewares/upload.js';
import { validate } from '../middlewares/validate.js';
import {
  buyerApplicationValidator,
  farmerApplicationValidator,
  listOwnApplicationsValidator,
} from '../validators/applicationValidator.js';

const applicationRoute = Router();
// FR-2c: only a general user may apply, because an account holds one role.
const guards = [authenticate, requireRole('general_user'), requireActiveAccount, applicationLimiter];

applicationRoute.use(noStore);

applicationRoute.post(
  '/farmer',
  guards,
  uploadImages(FARMER_DOCUMENTS),
  farmerApplicationValidator,
  validate,
  handleSubmitFarmerApplication,
);
applicationRoute.post(
  '/buyer',
  guards,
  uploadImages(BUYER_DOCUMENTS),
  buyerApplicationValidator,
  validate,
  handleSubmitBuyerApplication,
);
applicationRoute.get(
  '/me',
  authenticate,
  listOwnApplicationsValidator,
  validate,
  handleListOwnApplications,
);

export default applicationRoute;
