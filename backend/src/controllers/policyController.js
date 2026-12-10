import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { findCurrentPolicies, findPolicy } from '../models/policyModel.js';
import { publishPolicy } from '../services/policyService.js';
import { successResponse } from '../utils/response.js';

// FR-22a, FR-28g, FR-31e, FR-31f. One current text per kind; empty until one is published.
export const handleListPolicies = async (req, res) => {
  const items = await withTx(findCurrentPolicies);
  successResponse(res, { payload: { items } });
};

export const handleGetPolicy = async (req, res) => {
  const { kind, version } = matchedData(req);
  const policy = await withTx((client) => findPolicy(client, kind, version));
  if (!policy) {
    throw createHttpError(404, 'Policy not found', { code: 'POLICY_NOT_FOUND' });
  }
  successResponse(res, { payload: policy });
};

export const handleCreatePolicy = async (req, res) => {
  const data = matchedData(req, { locations: ['body'] });
  const actor = { actorId: req.user.id, ip: req.ip ?? null };
  const payload = await withTx((client) => publishPolicy(client, data, actor));
  successResponse(res, { status: 201, message: 'Policy published', payload });
};
