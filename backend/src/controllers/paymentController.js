import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { OUTCOMES } from '../config/payments.js';
import { findBuyerOrderRef, findOrderRef } from '../models/orderModel.js';
import {
  countOrderPayments,
  findBuyerOrderPayments,
  findOrderPaymentsForStaff,
} from '../models/paymentModel.js';
import {
  findWebhookGateway,
  lookupGatewayPayment,
  parseGatewayWebhook,
  requirePaymentGateway,
  startGatewayPayment,
} from '../services/paymentGatewayService.js';
import {
  applyGatewayAnswer,
  asParty,
  findOpenAttempt,
  getBuyerPayment,
  preparePayment,
  processWebhook,
  recordPaymentStartFailed,
  recordPaymentStarted,
  recordWebhook,
  verifyPayment,
} from '../services/paymentService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const orderNotFound = () =>
  createHttpError(404, 'Order not found', { code: 'ORDER_NOT_FOUND' });

const inProgress = () =>
  createHttpError(409, 'A payment for this order is in progress', {
    code: 'PAYMENT_IN_PROGRESS',
  });

// FR-24c: an open attempt is asked about before another starts. Still open at the gateway, the
// buyer continues it; otherwise it is closed or applied, and a new attempt may follow.
const checkOpenAttempt = async (gateway, buyerId, orderId) => {
  const open = await withTx((client) => findOpenAttempt(client, buyerId, orderId));
  if (!open) {
    return null;
  }
  if (open.gateway !== gateway.name) {
    throw inProgress();
  }
  const answer = await lookupGatewayPayment(gateway, open.merchant_ref);
  const { outcome } = await withTx((client) =>
    applyGatewayAnswer(client, asParty(buyerId), open.id, answer),
  );
  if (outcome !== OUTCOMES.pending) {
    return null;
  }
  if (!answer.redirectUrl) {
    throw inProgress();
  }
  const payment = await withTx((client) => getBuyerPayment(client, buyerId, open.id));
  return { payment, redirect_url: answer.redirectUrl, resumed: true };
};

// FR-23a, FR-23d, FR-23e, FR-24c, decision 5. The attempt is written and committed before the
// gateway is called, so the gateway never holds a payment this server does not know about.
export const handleCreatePayment = async (req, res) => {
  const data = matchedData(req);
  const buyerId = req.user.id;
  const gateway = requirePaymentGateway();

  const resumed = await checkOpenAttempt(gateway, buyerId, data.id);
  if (resumed) {
    successResponse(res, { message: 'Continue the payment in progress', payload: resumed });
    return;
  }

  const { payment, customerRef } = await withTx((client) =>
    preparePayment(client, buyerId, data.id, {
      snapshotVersion: data.snapshot_version,
      policyVersions: data.policy_versions,
      gateway: gateway.name,
    }),
  );
  let started;
  try {
    started = await startGatewayPayment(gateway, {
      merchantRef: payment.merchant_ref,
      amount: payment.amount,
      currency: payment.currency,
      customerRef,
    });
  } catch (error) {
    await withTx((client) => recordPaymentStartFailed(client, buyerId, payment));
    throw error;
  }
  const saved = await withTx((client) => recordPaymentStarted(client, buyerId, payment));
  successResponse(res, {
    status: 201,
    message: 'Payment started; continue at the payment gateway',
    payload: { payment: saved, redirect_url: started.redirectUrl, resumed: false },
  });
};

// FR-21b, FR-35b. The order's buyer only; anyone else gets 404 (FR-40g). No raw gateway data.
export const handleListOrderPayments = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const payload = await withTx(async (client) => {
    if (!(await findBuyerOrderRef(client, req.user.id, data.id))) {
      throw orderNotFound();
    }
    const total = await countOrderPayments(client, data.id);
    return pagedPayload(await findBuyerOrderPayments(client, req.user.id, data.id, page), total, page);
  });
  successResponse(res, { payload });
};

// Reconciliation staff: what the gateway said, too.
export const handleListOrderPaymentsForStaff = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const payload = await withTx(async (client) => {
    if (!(await findOrderRef(client, data.id))) {
      throw orderNotFound();
    }
    const total = await countOrderPayments(client, data.id);
    return pagedPayload(await findOrderPaymentsForStaff(client, data.id, page), total, page);
  });
  successResponse(res, { payload });
};

// FR-24a, FR-24b, FR-24c: the buyer came back from the gateway. The gateway is asked outside any
// transaction; a payment already applied is not asked about again.
export const handleVerifyPayment = async (req, res) => {
  const { id } = matchedData(req);
  const buyerId = req.user.id;
  const gateway = requirePaymentGateway();

  const payment = await withTx((client) => getBuyerPayment(client, buyerId, id));
  let answer = null;
  if (payment.status !== 'succeeded') {
    if (payment.gateway !== gateway.name) {
      throw createHttpError(409, 'This payment was made through another gateway', {
        code: 'PAYMENT_GATEWAY_CHANGED',
      });
    }
    answer = await lookupGatewayPayment(gateway, payment.merchant_ref);
  }
  const result = await withTx((client) => verifyPayment(client, buyerId, id, answer));
  // Committed first: the refused attempt is closed and staff are told, whatever the buyer sees.
  if (result.outcome === OUTCOMES.refused) {
    throw createHttpError(409, 'The gateway reported a different payment; it was not accepted', {
      code: 'PAYMENT_MISMATCH',
    });
  }
  successResponse(res, {
    message: 'Payment checked with the gateway',
    payload: {
      ...result,
      redirect_url: result.outcome === OUTCOMES.pending ? (answer?.redirectUrl ?? null) : null,
    },
  });
};

// FR-24a, FR-24b, FR-24d. Public: the provider calls it. The callback only names a payment; what
// happened is asked of the provider, outside any transaction, and applied once.
export const handlePaymentWebhook = async (req, res) => {
  const { provider } = matchedData(req, { locations: ['params'] });
  const body = matchedData(req, { locations: ['body'] });
  const gateway = findWebhookGateway(provider);
  const event = parseGatewayWebhook(gateway, { body });

  const stored = await withTx((client) => recordWebhook(client, gateway.name, event));
  if (!stored || stored.processed_at) {
    const outcome = stored ? OUTCOMES.duplicate : OUTCOMES.ignored;
    successResponse(res, { message: 'Callback received', payload: { outcome } });
    return;
  }
  const answer = await lookupGatewayPayment(gateway, event.merchantRef);
  const { outcome } = await withTx((client) => processWebhook(client, stored.id, answer));
  successResponse(res, { message: 'Callback received', payload: { outcome } });
};
