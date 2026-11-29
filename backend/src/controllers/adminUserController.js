import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { findAccountRestrictions } from '../models/accountRestrictionModel.js';
import { countUsers, findUserDetail, findUsers } from '../models/adminUserModel.js';
import { findBuyerProfile, findFarmerProfile } from '../models/profileModel.js';
import { changeAccountRestriction, withdrawVerification } from '../services/accountService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

export const handleListUsers = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { role: data.role ?? null, status: data.status ?? null, search: data.q ?? null };
  const payload = await withTx(async (client) => {
    const total = await countUsers(client, filter);
    return pagedPayload(await findUsers(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleGetUser = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx(async (client) => {
    const user = await findUserDetail(client, id);
    if (!user) {
      throw createHttpError(404, 'User not found', { code: 'USER_NOT_FOUND' });
    }
    return {
      ...user,
      farmer_profile: await findFarmerProfile(client, user.id),
      buyer_profile: await findBuyerProfile(client, user.id),
      restrictions: await findAccountRestrictions(client, user.id),
    };
  });
  successResponse(res, { payload });
};

export const handleWithdrawVerification = async (req, res) => {
  const { id, reason } = matchedData(req);
  const payload = await withTx((client) =>
    withdrawVerification(client, {
      actorId: req.user.id,
      targetId: id,
      reason,
      ip: req.ip ?? null,
    }),
  );
  successResponse(res, { message: 'Verification withdrawn', payload });
};

const handleRestriction =(action, message) => async (req, res) => {
  const { id, reason } = matchedData(req);
  const payload = await withTx((client) =>
    changeAccountRestriction(client, {
      action,
      actorId: req.user.id,
      targetId: id,
      reason,
      ip: req.ip ?? null,
    }),
  );
  successResponse(res, { message, payload });
};

export const handleSuspendUser = handleRestriction('suspend', 'User suspended');
export const handleBanUser = handleRestriction('ban', 'User banned');
export const handleReinstateUser = handleRestriction('reinstate', 'User reinstated');
