import { Router } from 'express';
import { handleCompleteFakePayment } from '../controllers/fakeGatewayController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { noStore } from '../middlewares/noStore.js';
import { fakePaymentCompleteLimiter } from '../middlewares/rateLimit.js';
import { validate } from '../middlewares/validate.js';
import { fakeCompleteValidator } from '../validators/paymentValidator.js';

// API_PLAN decision 3: answers 404 unless PAYMENT_GATEWAY=fake (in production also
// ALLOW_FAKE_PAYMENTS=true). Removed when a real gateway is connected. The buyer who started the
// payment completes it; anyone else finds nothing.
const fakeGatewayRoute = Router();

fakeGatewayRoute.post(
  '/sessions/:merchant_ref/complete',
  noStore,
  authenticate,
  fakePaymentCompleteLimiter,
  fakeCompleteValidator,
  validate,
  handleCompleteFakePayment,
);

export default fakeGatewayRoute;
