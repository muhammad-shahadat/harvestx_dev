// FR-23e, FR-24a, API_PLAN decision 3: the one place that talks to the payment gateway. A real
// provider plugs in later by implementing the interface described in fakePaymentGateway.js. Every
// call here may wait on the network (the fake waits on the database), so none of them runs
// inside a transaction.
import createHttpError from 'http-errors';
import { env } from '../config/env.js';
import { GATEWAY_TIMEOUT_MS, PROVIDER_STATUSES } from '../config/payments.js';
import { FAILURE_REASON_MAX, REFUND_PROVIDER_STATUSES } from '../config/refunds.js';
import { isDecimalText } from '../utils/decimalText.js';
import { FAKE_GATEWAY_NAME, createFakeGateway } from './fakePaymentGateway.js';

const buildGateway = (name) => {
  if (name === FAKE_GATEWAY_NAME) {
    return createFakeGateway({ appUrl: env.appUrl });
  }
  // PAYMENT_GATEWAY=off.
  return null;
};

const configured = buildGateway(env.paymentGateway);
let active = configured;

// Tests switch the gateway off (null) and back; with no argument the configured one returns.
export const setPaymentGateway = (gateway = configured) => {
  active = gateway;
};

export const isGatewayActive = (name) => active?.name === name;

// Payments are refused while the gateway is off; reads of past payments still work.
export const requirePaymentGateway = () => {
  if (!active) {
    throw createHttpError(503, 'Payments are switched off', { code: 'PAYMENT_GATEWAY_OFF' });
  }
  return active;
};

// A callback names its provider in the path. While the gateway is off, or for any other name,
// there is nobody to verify it with.
export const findWebhookGateway = (provider) => {
  if (!active || active.name !== provider) {
    throw createHttpError(404, 'Unknown payment provider', { code: 'PAYMENT_PROVIDER_NOT_FOUND' });
  }
  return active;
};

const unavailable = () =>
  createHttpError(503, 'The payment gateway is not reachable; try again shortly', {
    code: 'PAYMENT_GATEWAY_UNAVAILABLE',
  });

const withTimeout = async (work) => {
  let timer;
  try {
    return await Promise.race([
      work,
      new Promise((resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('The payment gateway timed out')),
          GATEWAY_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

// Only the message is logged: a provider's error may quote the request, and with it references
// that are nobody else's business.
const callGateway = async (label, work) => {
  try {
    return await withTimeout(work());
  } catch (error) {
    console.error(`Payment gateway ${label} failed:`, error?.message);
    throw unavailable();
  }
};

export const startGatewayPayment = async (gateway, payment) => {
  const started = await callGateway('start', () => gateway.startPayment(payment));
  if (typeof started?.redirectUrl !== 'string' || !started.redirectUrl) {
    console.error('Payment gateway start gave no redirect address');
    throw unavailable();
  }
  return { redirectUrl: started.redirectUrl };
};

const textOrNull = (value) => (typeof value === 'string' && value ? value : null);

// The provider's answer in one shape. Anything it cannot vouch for is null, and an amount that is
// not plain decimal text never matches (paymentService.js compares it as text).
export const lookupGatewayPayment = async (gateway, merchantRef) => {
  const answer = await callGateway('lookup', () => gateway.lookupPayment(merchantRef));
  if (!PROVIDER_STATUSES.includes(answer?.status)) {
    console.error('Payment gateway lookup gave an unknown status');
    throw unavailable();
  }
  const amount = isDecimalText(answer.amount, { scale: 2 }) ? answer.amount : null;
  return {
    status: answer.status,
    merchantRef: textOrNull(answer.merchantRef),
    providerTxnId: textOrNull(answer.providerTxnId),
    amount,
    currency: textOrNull(answer.currency),
    redirectUrl: textOrNull(answer.redirectUrl),
    raw: answer.raw && typeof answer.raw === 'object' ? answer.raw : null,
  };
};

// FR-25a, FR-25b. `refundRef` is the refund's own id: a provider refunds once per reference, so
// asking again after a timeout, or from two requests at once, never pays the buyer twice. The
// answer in one shape; a processed refund without the provider's reference cannot be recorded
// (FR-25b), so it counts as no answer.
export const refundGatewayPayment = async (gateway, refund) => {
  const answer = await callGateway('refund', () => gateway.refundPayment(refund));
  if (!REFUND_PROVIDER_STATUSES.includes(answer?.status)) {
    console.error('Payment gateway refund gave an unknown status');
    throw unavailable();
  }
  const providerRefundRef = textOrNull(answer.providerRefundRef);
  if (answer.status === 'processed' && !providerRefundRef) {
    console.error('Payment gateway refund gave no reference');
    throw unavailable();
  }
  return {
    status: answer.status,
    providerRefundRef,
    failureReason:
      answer.status === 'failed'
        ? (textOrNull(answer.failureReason) ?? 'refused_by_provider').slice(0, FAILURE_REASON_MAX)
        : null,
  };
};

// The callback only names a payment; it is never trusted for what happened (FR-24a).
export const parseGatewayWebhook = (gateway, request) => {
  const event = gateway.parseWebhook(request);
  if (!event) {
    throw createHttpError(422, 'This is not a callback from the payment provider', {
      code: 'INVALID_WEBHOOK',
      errors: [{ field: '', message: 'The callback has the wrong format' }],
    });
  }
  return event;
};
