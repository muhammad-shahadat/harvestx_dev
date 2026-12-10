import { randomUUID } from 'node:crypto';
import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import {
  FAKE_GATEWAY_NAME,
  FAKE_OUTCOMES,
  completeFakeSession,
} from '../services/fakePaymentGateway.js';
import { isGatewayActive } from '../services/paymentGatewayService.js';
import { successResponse } from '../utils/response.js';

// API_PLAN decision 3, fake gateway only: stands in for the buyer on the provider's page. It
// records the outcome where the fake gateway reads it back (fakeGatewayModel.js); the order and
// the payment change only when the server hears about it, through POST /payments/:id/verify or
// the callback returned below.
export const handleCompleteFakePayment = async (req, res) => {
  if (!isGatewayActive(FAKE_GATEWAY_NAME)) {
    throw createHttpError(404, 'Route not found', { code: 'ROUTE_NOT_FOUND' });
  }
  const data = matchedData(req);
  const actor = { actorId: req.user.id, ip: req.ip ?? null };
  const session = await withTx((client) =>
    completeFakeSession(client, actor, data.merchant_ref, { status: FAKE_OUTCOMES[data.outcome] }),
  );
  // Another buyer's payment looks like no payment.
  if (!session) {
    throw createHttpError(404, 'Payment not found', { code: 'PAYMENT_NOT_FOUND' });
  }
  successResponse(res, {
    message: session.changed ? 'Payment completed at the gateway' : 'This payment was already completed',
    payload: {
      merchant_ref: session.merchantRef,
      status: session.status,
      provider_txn_id: session.providerTxnId,
      changed: session.changed,
      // What a provider would send next.
      webhook: {
        path: `/api/v1/payments/webhooks/${FAKE_GATEWAY_NAME}`,
        body: { event_id: `evt_${randomUUID()}`, merchant_ref: session.merchantRef },
      },
    },
  });
};
