import { Router } from 'express';
import { handleGetUploadRules } from '../controllers/listingPhotoController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';

const listingUploadRuleRoute = Router();

// FR-10a, FR-10f: so the client can check and compress before sending.
listingUploadRuleRoute.get('/', noStore, authenticate, requireRole('farmer'), handleGetUploadRules);

export default listingUploadRuleRoute;
