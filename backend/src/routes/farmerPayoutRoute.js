import { Router } from 'express';
import { handleListOwnPayouts } from '../controllers/payoutController.js';
import {
  handleGetOwnPayoutMethod,
  handleSubmitPayoutMethod,
} from '../controllers/payoutMethodController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { noStore } from '../middlewares/noStore.js';
import { payoutMethodLimiter } from '../middlewares/rateLimit.js';
import { validate } from '../middlewares/validate.js';
import { ownPayoutsValidator, submitPayoutMethodValidator } from '../validators/payoutValidator.js';

// FR-31a, FR-32e. No role guard on purpose: someone whose farmer verification was withdrawn is
// still owed for their orders (FR-3h, decision 19). Who may go on is read from the database in the
// handler's transaction, and every query is filtered by the caller's id.
const farmerPayoutRoute = Router();

const guards = [noStore, authenticate];

farmerPayoutRoute.get('/payout-method', guards, handleGetOwnPayoutMethod);
farmerPayoutRoute.post(
  '/payout-method',
  guards,
  payoutMethodLimiter,
  submitPayoutMethodValidator,
  validate,
  handleSubmitPayoutMethod,
);
farmerPayoutRoute.get('/payouts', guards, ownPayoutsValidator, validate, handleListOwnPayouts);

export default farmerPayoutRoute;
