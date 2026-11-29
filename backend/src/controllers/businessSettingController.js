import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import {
  countSettingVersions,
  findCurrentSettings,
  findSettingVersions,
} from '../models/businessSettingModel.js';
import { addSettingVersion, requireKnownSetting } from '../services/businessSettingService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

// A few dozen keys at most, so the list is not paged.
export const handleListBusinessSettings = async (req, res) => {
  const items = await withTx(findCurrentSettings);
  successResponse(res, { payload: { items } });
};

export const handleListSettingVersions = async (req, res) => {
  const data = matchedData(req);
  requireKnownSetting(data.key);
  const page = toPage(data);
  const payload = await withTx(async (client) => {
    const total = await countSettingVersions(client, data.key);
    return pagedPayload(await findSettingVersions(client, data.key, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleCreateSettingVersion = async (req, res) => {
  const { key, value, reason } = matchedData(req);
  const actor = { actorId: req.user.id, ip: req.ip ?? null };
  const payload = await withTx((client) =>
    addSettingVersion(client, { key, value, reason }, actor),
  );
  successResponse(res, { status: 201, message: 'Setting changed', payload });
};
