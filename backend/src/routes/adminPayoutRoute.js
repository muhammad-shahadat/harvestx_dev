import { Router } from 'express';
import {
  handleCreatePayout,
  handleListPayouts,
  handleListSettlements,
  handleMarkPayoutFailed,
  handleMarkPayoutPaid,
  handleReversePayout,
  handleStartPayout,
} from '../controllers/payoutController.js';
import {
  handleAccessAccountNumber,
  handleListPayoutMethods,
  handleRejectPayoutMethod,
  handleVerifyPayoutMethod,
} from '../controllers/payoutMethodController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { accountNumberAccessLimiter } from '../middlewares/rateLimit.js';
import { validate } from '../middlewares/validate.js';
import {
  createPayoutValidator,
  idWithReasonValidator,
  listPayoutMethodsValidator,
  listPayoutsValidator,
  listSettlementsValidator,
  markPayoutPaidValidator,
  payoutIdValidator,
  verifyPayoutMethodValidator,
} from '../validators/payoutValidator.js';

// FR-31, FR-32, FR-35c, FR-36h: administrators holding `payouts`. Guards are set per route, as
// other routers share /admin.
const adminPayoutRoute = Router();

const guards = [noStore, authenticate, requireRole('admin'), requirePermission('payouts')];

const post = (path, ...handlers) => adminPayoutRoute.post(path, guards, ...handlers);
const get = (path, ...handlers) => adminPayoutRoute.get(path, guards, ...handlers);

get('/payout-methods', listPayoutMethodsValidator, validate, handleListPayoutMethods);
post('/payout-methods/:id/verify', verifyPayoutMethodValidator, validate, handleVerifyPayoutMethod);
post('/payout-methods/:id/reject', idWithReasonValidator, validate, handleRejectPayoutMethod);
// FR-31c, FR-40c, decision 6: the only response that holds a full account number.
post(
  '/payout-methods/:id/account-number-accesses',
  accountNumberAccessLimiter,
  idWithReasonValidator,
  validate,
  handleAccessAccountNumber,
);

get('/settlements', listSettlementsValidator, validate, handleListSettlements);

get('/payouts', listPayoutsValidator, validate, handleListPayouts);
post('/payouts', createPayoutValidator, validate, handleCreatePayout);
post('/payouts/:id/start-processing', payoutIdValidator, validate, handleStartPayout);
post('/payouts/:id/mark-paid', markPayoutPaidValidator, validate, handleMarkPayoutPaid);
post('/payouts/:id/mark-failed', idWithReasonValidator, validate, handleMarkPayoutFailed);
post('/payouts/:id/reverse', idWithReasonValidator, validate, handleReversePayout);

export default adminPayoutRoute;
