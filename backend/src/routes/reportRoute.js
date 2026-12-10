import { Router } from 'express';
import { handleCreateReport } from '../controllers/reportController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { noStore } from '../middlewares/noStore.js';
import { reportLimiter } from '../middlewares/rateLimit.js';
import { validate } from '../middlewares/validate.js';
import { createReportValidator } from '../validators/reportValidator.js';

const reportRoute = Router();

// FR-15a: any logged-in user may report what they can see.
reportRoute.post(
  '/',
  noStore,
  authenticate,
  reportLimiter,
  createReportValidator,
  validate,
  handleCreateReport,
);

export default reportRoute;
