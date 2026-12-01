import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { upazilaExists } from '../models/masterDataModel.js';
import {
  countPriceEntries,
  countPriceEntryRevisions,
  countRetailPrices,
  findPriceEntries,
  findPriceEntryById,
  findPriceEntryRevisions,
  findRetailPrices,
} from '../models/priceEntryModel.js';
import {
  correctPriceEntry,
  createPriceEntry,
  expirePriceEntry,
  priceEntryNotFound,
} from '../services/priceEntryService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const actorOf = (req) => ({ actorId: req.user.id, ip: req.ip ?? null });

export const handleListPriceEntries = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = {
    priceType: data.price_type ?? null,
    cropId: data.crop_id ?? null,
    marketId: data.market_id ?? null,
  };
  const payload = await withTx(async (client) => {
    const total = await countPriceEntries(client, filter);
    return pagedPayload(await findPriceEntries(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleCreatePriceEntry = async (req, res) => {
  const data = matchedData(req, { locations: ['body'] });
  const payload = await withTx((client) => createPriceEntry(client, data, actorOf(req)));
  successResponse(res, { status: 201, message: 'Price entry added', payload });
};

export const handleCorrectPriceEntry = async (req, res) => {
  const { id } = matchedData(req, { locations: ['params'] });
  const changes = matchedData(req, { locations: ['body'] });
  const payload = await withTx((client) => correctPriceEntry(client, id, changes, actorOf(req)));
  successResponse(res, { message: 'Price entry corrected', payload });
};

export const handleExpirePriceEntry = async (req, res) => {
  const { id } = matchedData(req, { locations: ['params'] });
  const { reason = null } = matchedData(req, { locations: ['body'] });
  const payload = await withTx((client) => expirePriceEntry(client, id, reason, actorOf(req)));
  successResponse(res, { message: 'Price entry expired', payload });
};

export const handleListPriceEntryRevisions = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const payload = await withTx(async (client) => {
    if (!(await findPriceEntryById(client, data.id))) {
      throw priceEntryNotFound();
    }
    const total = await countPriceEntryRevisions(client, data.id);
    return pagedPayload(await findPriceEntryRevisions(client, data.id, page), total, page);
  });
  successResponse(res, { payload });
};

// FR-5d, FR-33. price_kind lets the client keep these apart from asking prices (FR-33c).
export const handleListRetailPrices = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const payload = await withTx(async (client) => {
    if (!(await upazilaExists(client, data.id))) {
      throw createHttpError(404, 'Upazila not found', { code: 'UPAZILA_NOT_FOUND' });
    }
    const total = await countRetailPrices(client, data.id);
    const items = await findRetailPrices(client, data.id, page);
    return { price_kind: 'retail', ...pagedPayload(items, total, page) };
  });
  successResponse(res, {
    // FR-33d, FR-34e.
    message: payload.pagination.total === 0 ? 'No recent price information' : 'OK',
    payload,
  });
};
