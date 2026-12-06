import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { isActiveCrop } from '../models/masterDataModel.js';
import {
  countPriceGapCrops,
  findCropPriceGap,
  findPriceGapCropIds,
  findPriceGaps,
} from '../models/priceGapModel.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

// FR-42f: the whole view is an estimate. FR-42h: it reports figures and recommends none.
const VIEW = { currency: 'BDT', price_unit: 'kg', is_estimate: true };

export const handleListPriceGaps = async (req, res) => {
  const page = toPage(matchedData(req));
  const payload = await withTx(async (client) => {
    const total = await countPriceGapCrops(client);
    const cropIds = await findPriceGapCropIds(client, page);
    return { ...VIEW, ...pagedPayload(await findPriceGaps(client, cropIds), total, page) };
  });
  successResponse(res, { payload });
};

export const handleGetCropPriceGap = async (req, res) => {
  const { id, quantity_kg: quantityKg = null } = matchedData(req);
  const gap = await withTx(async (client) => {
    if (!(await isActiveCrop(client, id))) {
      throw createHttpError(404, 'Crop not found', { code: 'CROP_NOT_FOUND' });
    }
    return findCropPriceGap(client, id, quantityKg);
  });
  successResponse(res, { payload: { ...VIEW, ...gap } });
};
