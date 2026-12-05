import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { findBuyerOrderRef } from '../models/orderModel.js';
import {
  countBuyerOrderRefunds,
  countRefundsForStaff,
  findBuyerOrderRefunds,
  findRefundsForStaff,
} from '../models/refundModel.js';
import {
  refundGatewayPayment,
  requirePaymentGateway,
} from '../services/paymentGatewayService.js';
import {
  approveRefund,
  createRefund,
  prepareRefundProcessing,
  recordRefundOutcome,
} from '../services/refundService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const actorOf = (req) => ({ actorId: req.user.id, ip: req.ip ?? null });

// FR-25d, FR-35c. Newest first.
export const handleListRefunds = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = {
    status: data.status ?? null,
    category: data.category ?? null,
    orderId: data.order_id ?? null,
  };
  const payload = await withTx(async (client) => {
    const total = await countRefundsForStaff(client, filter);
    return pagedPayload(await findRefundsForStaff(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

// FR-25a, FR-25b, FR-25c, FR-36h.
export const handleCreateRefund = async (req, res) => {
  const data = matchedData(req);
  const payload = await withTx((client) =>
    createRefund(client, actorOf(req), {
      paymentId: data.payment_id,
      amount: data.amount,
      reason: data.reason,
      category: data.category,
      affectsProductValue: data.affects_product_value,
    }),
  );
  successResponse(res, { status: 201, message: 'Refund requested', payload });
};

// FR-25a, FR-25d.
export const handleApproveRefund = async (req, res) => {
  const { id, reason = null } = matchedData(req);
  const payload = await withTx((client) => approveRefund(client, actorOf(req), id, { reason }));
  successResponse(res, { message: 'Refund approved', payload });
};

const PROCESS_MESSAGES = {
  processed: 'Refund paid back to the buyer',
  failed: 'The payment gateway refused the refund',
  pending: 'The payment gateway is still working on the refund; process it again to check',
};

// FR-25b, FR-25d, FR-25e. The gateway is asked outside any transaction, with the refund's own id
// as its reference, so asking again after a timeout never refunds twice. A gateway that cannot be
// reached leaves the refund approved (503).
export const handleProcessRefund = async (req, res) => {
  const { id } = matchedData(req);
  const gateway = requirePaymentGateway();
  const refund = await withTx((client) => prepareRefundProcessing(client, id, gateway.name));
  const answer = await refundGatewayPayment(gateway, {
    refundRef: refund.id,
    merchantRef: refund.merchant_ref,
    providerTxnId: refund.provider_txn_id,
    amount: refund.amount,
    currency: refund.currency,
  });
  const payload = await withTx((client) => recordRefundOutcome(client, actorOf(req), id, answer));
  successResponse(res, { message: PROCESS_MESSAGES[payload.outcome], payload });
};

// FR-25d, FR-40g: the order's buyer only; anyone else, the farmer included, gets 404.
export const handleListOrderRefunds = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const payload = await withTx(async (client) => {
    if (!(await findBuyerOrderRef(client, req.user.id, data.id))) {
      throw createHttpError(404, 'Order not found', { code: 'ORDER_NOT_FOUND' });
    }
    const total = await countBuyerOrderRefunds(client, req.user.id, data.id);
    return pagedPayload(
      await findBuyerOrderRefunds(client, req.user.id, data.id, page),
      total,
      page,
    );
  });
  successResponse(res, { payload });
};
