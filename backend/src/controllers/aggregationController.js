import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { countPools, findPools } from '../models/aggregationPoolModel.js';
import { countThresholds, findThresholds } from '../models/aggregationThresholdModel.js';
import {
  chooseShortfall,
  closePoolAsStaff,
  getListingProgress,
  getOrderProgress,
  removeThreshold,
  setThreshold,
} from '../services/aggregationService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const actorOf = (req) => ({ actorId: req.user.id, ip: req.ip ?? null });

// FR-16a.
export const handleListThresholds = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = {
    districtId: data.district_id ?? null,
    cropId: data.crop_id ?? null,
    isActive: data.is_active ?? null,
  };
  const payload = await withTx(async (client) => {
    const total = await countThresholds(client, filter);
    return pagedPayload(await findThresholds(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

// FR-16a, FR-16c, FR-17b.
export const handleSetThreshold = async (req, res) => {
  const data = matchedData(req, { locations: ['body'] });
  const payload = await withTx((client) =>
    setThreshold(client, actorOf(req), {
      districtId: data.district_id,
      cropId: data.crop_id,
      minKg: data.min_kg,
      reason: data.reason ?? null,
    }),
  );
  successResponse(res, { status: 201, message: 'Threshold set', payload });
};

// FR-16c, FR-16d.
export const handleDeactivateThreshold = async (req, res) => {
  const { id, reason = null } = matchedData(req);
  const payload = await withTx((client) => removeThreshold(client, actorOf(req), id, { reason }));
  successResponse(res, { message: 'Threshold removed', payload });
};

// FR-18a.
export const handleGetListingAggregation = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getListingProgress(client, id));
  successResponse(res, { payload });
};

export const handleGetOrderAggregation = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getOrderProgress(client, req.user.id, id));
  successResponse(res, { payload });
};

// FR-18b, FR-18c.
export const handleShortfallChoice = async (req, res) => {
  const { id, choice } = matchedData(req);
  const payload = await withTx((client) => chooseShortfall(client, req.user.id, id, { choice }));
  successResponse(res, {
    message:
      choice === 'wait'
        ? 'You are waiting for the district total'
        : 'Order cancelled; no charge, and the stock is released',
    payload,
  });
};

// FR-17c, FR-17f, FR-35c, FR-35d.
export const handleListPools = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = {
    status: data.status ?? null,
    districtId: data.district_id ?? null,
    cropId: data.crop_id ?? null,
  };
  const payload = await withTx(async (client) => {
    const total = await countPools(client, filter);
    return pagedPayload(await findPools(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

// FR-17f.
export const handleClosePool = async (req, res) => {
  const { id, reason = null } = matchedData(req);
  const payload = await withTx((client) => closePoolAsStaff(client, actorOf(req), id, { reason }));
  successResponse(res, { message: 'Pool closed', payload });
};
