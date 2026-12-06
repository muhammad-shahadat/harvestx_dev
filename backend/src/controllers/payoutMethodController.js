import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import {
  countPayoutMethodsForStaff,
  findPayoutMethodsForStaff,
} from '../models/payoutMethodModel.js';
import {
  getOwnPayoutMethod,
  rejectPayoutMethod,
  revealAccountNumber,
  submitPayoutMethod,
  verifyPayoutMethod,
} from '../services/payoutMethodService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const actorOf = (req) => ({ actorId: req.user.id, ip: req.ip ?? null });

// FR-31a, FR-31c: the caller's own, with the last four digits only.
export const handleGetOwnPayoutMethod = async (req, res) => {
  const payload = await withTx((client) => getOwnPayoutMethod(client, req.user));
  successResponse(res, { payload });
};

// FR-31a, FR-31b, FR-40a.
export const handleSubmitPayoutMethod = async (req, res) => {
  const data = matchedData(req);
  const payload = await withTx((client) =>
    submitPayoutMethod(client, actorOf(req), req.user, {
      kind: data.kind,
      provider: data.provider,
      accountName: data.account_name,
      accountNumber: data.account_number,
      branch: data.branch ?? null,
      routingNumber: data.routing_number ?? null,
    }),
  );
  successResponse(res, { status: 201, message: 'Payout details saved for verification', payload });
};

// FR-31b, FR-31c.
export const handleListPayoutMethods = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { status: data.status ?? 'pending_verification' };
  const payload = await withTx(async (client) => {
    const total = await countPayoutMethodsForStaff(client, filter);
    return pagedPayload(await findPayoutMethodsForStaff(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleVerifyPayoutMethod = async (req, res) => {
  const { id, reason = null } = matchedData(req);
  const payload = await withTx((client) =>
    verifyPayoutMethod(client, actorOf(req), id, { reason }),
  );
  successResponse(res, { message: 'Payout method verified', payload });
};

export const handleRejectPayoutMethod = async (req, res) => {
  const { id, reason } = matchedData(req);
  const payload = await withTx((client) =>
    rejectPayoutMethod(client, actorOf(req), id, { reason }),
  );
  successResponse(res, { message: 'Payout method rejected', payload });
};

// FR-31c, FR-32a, FR-36h.
export const handleAccessAccountNumber = async (req, res) => {
  const { id, reason } = matchedData(req);
  const payload = await withTx((client) =>
    revealAccountNumber(client, actorOf(req), id, { reason }),
  );
  successResponse(res, { status: 201, message: 'Account number access recorded', payload });
};
