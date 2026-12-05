import { Router } from 'express';
import { handlePaymentWebhook, handleVerifyPayment } from '../controllers/paymentController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { noStore } from '../middlewares/noStore.js';
import { paymentVerifyLimiter } from '../middlewares/rateLimit.js';
import { validate } from '../middlewares/validate.js';
import { paymentIdValidator, webhookValidator } from '../validators/paymentValidator.js';

const paymentRoute = Router();

// FR-24a, FR-24b. Public: the provider calls it and has no account. Nothing in the callback is
// trusted; the provider is asked what happened.
paymentRoute.post('/webhooks/:provider', noStore, webhookValidator, validate, handlePaymentWebhook);

// FR-24a to FR-24c: the buyer back from the gateway. The model matches the payment's buyer.
paymentRoute.post(
  '/:id/verify',
  noStore,
  authenticate,
  paymentVerifyLimiter,
  paymentIdValidator,
  validate,
  handleVerifyPayment,
);

export default paymentRoute;
