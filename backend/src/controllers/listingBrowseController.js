import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import {
  countLiveListings,
  findLiveListingById,
  findLiveListings,
} from '../models/listingBrowseModel.js';
import { upazilaExists } from '../models/masterDataModel.js';
import { presentListingCard, presentListingPage } from '../services/listingBrowseView.js';
import { containsPattern } from '../utils/like.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const listPage = async (client, filter, page) => {
  const total = await countLiveListings(client, filter);
  const rows = await findLiveListings(client, filter, page);
  return pagedPayload(rows.map(presentListingCard), total, page);
};

export const handleSearchListings = async (req, res) => {
  const data = matchedData(req);
  const filter = {
    pattern: data.q === undefined ? null : containsPattern(data.q),
    districtId: data.district_id ?? null,
    upazilaId: data.upazila_id ?? null,
    cropId: data.crop_id ?? null,
  };
  const payload = await withTx((client) => listPage(client, filter, toPage(data)));
  successResponse(res, { payload });
};

export const handleListUpazilaListings = async (req, res) => {
  const data = matchedData(req);
  const filter = { pattern: null, districtId: null, upazilaId: data.id, cropId: null };
  const payload = await withTx(async (client) => {
    if (!(await upazilaExists(client, data.id))) {
      throw createHttpError(404, 'Upazila not found', { code: 'UPAZILA_NOT_FOUND' });
    }
    return listPage(client, filter, toPage(data));
  });
  successResponse(res, { payload });
};

// A listing that is not live is 404 for everyone here; its farmer has /farmers/me/listings/:id.
export const handleGetLiveListing = async (req, res) => {
  const { id } = matchedData(req);
  const listing = await withTx((client) => findLiveListingById(client, id));
  if (!listing) {
    throw createHttpError(404, 'Listing not found', { code: 'LISTING_NOT_FOUND' });
  }
  successResponse(res, { payload: presentListingPage(listing, req.user) });
};
