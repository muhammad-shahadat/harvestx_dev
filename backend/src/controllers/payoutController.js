import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { findPayoutAccess } from '../models/payoutMethodModel.js';
import {
  countFarmerPayouts,
  countPayoutsForStaff,
  findFarmerOrderPayouts,
  findFarmerPayouts,
  findOrderPayoutsForStaff,
  findPayoutsForStaff,
} from '../models/payoutModel.js';
import {
  countStatementsForStaff,
  findFarmerStatement,
  findStatementForStaff,
  findStatementsForStaff,
} from '../models/settlementModel.js';
import {
  createPayout,
  markPayoutFailed,
  markPayoutPaid,
  reversePayout,
  startPayout,
} from '../services/payoutService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const actorOf = (req) => ({ actorId: req.user.id, ip: req.ip ?? null });

const settlementNotFound = () =>
  createHttpError(404, 'Settlement not found', { code: 'SETTLEMENT_NOT_FOUND' });

// FR-31d, FR-31h, FR-32e, FR-40g: the order's farmer, whatever their current role (decision 19).
// Anyone else, the buyer included, gets 404.
export const handleGetOrderSettlement = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx(async (client) => {
    const statement = await findFarmerStatement(client, req.user.id, id);
    if (!statement) {
      throw settlementNotFound();
    }
    return { ...statement, payouts: await findFarmerOrderPayouts(client, req.user.id, id) };
  });
  successResponse(res, { payload });
};

export const handleGetOrderSettlementForStaff = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx(async (client) => {
    const statement = await findStatementForStaff(client, id);
    if (!statement) {
      throw settlementNotFound();
    }
    return { ...statement, payouts: await findOrderPayoutsForStaff(client, id) };
  });
  successResponse(res, { payload });
};

// FR-31g, FR-35c.
export const handleListSettlements = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const view = data.status ?? null;
  const payload = await withTx(async (client) => {
    const total = await countStatementsForStaff(client, view);
    return pagedPayload(await findStatementsForStaff(client, view, page), total, page);
  });
  successResponse(res, { payload });
};

// FR-32e, FR-35a, FR-3h: anyone who has been a farmer reads their own history.
export const handleListOwnPayouts = async (req, res) => {
  const page = toPage(matchedData(req));
  const payload = await withTx(async (client) => {
    if (!(await findPayoutAccess(client, req.user.id)).has_profile) {
      throw createHttpError(403, 'You may not do this', { code: 'FORBIDDEN' });
    }
    const total = await countFarmerPayouts(client, req.user.id);
    return pagedPayload(await findFarmerPayouts(client, req.user.id, page), total, page);
  });
  successResponse(res, { payload });
};

// FR-32b, FR-35c.
export const handleListPayouts = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = {
    status: data.status ?? null,
    orderId: data.order_id ?? null,
    farmerId: data.farmer_id ?? null,
  };
  const payload = await withTx(async (client) => {
    const total = await countPayoutsForStaff(client, filter);
    return pagedPayload(await findPayoutsForStaff(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

// FR-31b, FR-31g, FR-32a, FR-32c, FR-32d.
export const handleCreatePayout = async (req, res) => {
  const data = matchedData(req);
  const payload = await withTx((client) =>
    createPayout(client, actorOf(req), {
      // Compared with the id as the database writes it.
      settlementId: data.settlement_id.toLowerCase(),
      amount: data.amount,
      retryOfId: data.retry_of_id ?? null,
      reason: data.reason ?? null,
    }),
  );
  successResponse(res, { status: 201, message: 'Payout recorded', payload });
};

export const handleStartPayout = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => startPayout(client, actorOf(req), id));
  successResponse(res, { message: 'Payout is being processed', payload });
};

export const handleMarkPayoutPaid = async (req, res) => {
  const data = matchedData(req);
  const payload = await withTx((client) =>
    markPayoutPaid(client, actorOf(req), data.id, {
      reference: data.reference,
      paidOn: data.paid_on,
    }),
  );
  successResponse(res, { message: 'Payout marked as paid', payload });
};

export const handleMarkPayoutFailed = async (req, res) => {
  const { id, reason } = matchedData(req);
  const payload = await withTx((client) => markPayoutFailed(client, actorOf(req), id, { reason }));
  successResponse(res, { message: 'Payout marked as failed', payload });
};

export const handleReversePayout = async (req, res) => {
  const { id, reason } = matchedData(req);
  const payload = await withTx((client) => reversePayout(client, actorOf(req), id, { reason }));
  successResponse(res, { message: 'Payout reversed', payload });
};
