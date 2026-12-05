import { randomUUID } from 'node:crypto';
import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { FAKE_GATEWAY_NAME, completeFakePayment } from '../services/fakePaymentGateway.js';
import { isGatewayActive } from '../services/paymentGatewayService.js';
import { successResponse } from '../utils/response.js';

// API_PLAN decision 3, development only: stands in for the buyer on the provider's page. Nothing
// here touches the database. The order changes only when the server hears about it, through
// POST /payments/:id/verify or the callback returned below.
export const handleCompleteFakePayment = async (req, res) => {
  if (!isGatewayActive(FAKE_GATEWAY_NAME)) {
    throw createHttpError(404, 'Route not found', { code: 'ROUTE_NOT_FOUND' });
  }
  const data = matchedData(req);
  const session = completeFakePayment(data.merchant_ref, {
    outcome: data.outcome,
    customerRef: req.user.id,
    amount: data.amount ?? null,
    currency: data.currency ?? null,
  });
  // Another buyer's payment looks like no payment.
  if (!session) {
    throw createHttpError(404, 'Payment not found', { code: 'PAYMENT_NOT_FOUND' });
  }
  successResponse(res, {
    message: session.changed ? 'Fake payment completed' : 'This fake payment was already completed',
    payload: {
      merchant_ref: session.merchantRef,
      status: session.status,
      provider_txn_id: session.providerTxnId,
      // What a provider would send next.
      webhook: {
        path: `/api/v1/payments/webhooks/${FAKE_GATEWAY_NAME}`,
        body: { event_id: `evt_${randomUUID()}`, merchant_ref: session.merchantRef },
      },
    },
  });
};
