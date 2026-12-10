import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { countListings, findListings } from '../models/listingModel.js';
import { findStockMovements } from '../models/stockMovementModel.js';
import {
  adjustStock,
  changeListing,
  changeListingContent,
  closeListing,
  createListing,
  getListingDetail,
  pauseListing,
  requireOwnListing,
  resumeListing,
  submitListing,
} from '../services/listingService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const DEFAULT_LIMIT = 20;

// FR-14d: the sender is told when something was hidden.
const savedWithMasking = (res, { listing, maskedFields }, message, status) =>
  successResponse(res, {
    status,
    message:
      maskedFields.length > 0 ? `${message}; contact details or links were hidden` : message,
    payload: { ...listing, masked_fields: maskedFields },
  });

export const handleListMyListings = async (req, res) => {
  const page = toPage(matchedData(req));
  const payload = await withTx(async (client) => {
    const total = await countListings(client, req.user.id);
    return pagedPayload(await findListings(client, req.user.id, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleGetMyListing = async (req, res) => {
  const { id } = matchedData(req);
  const listing = await withTx((client) => getListingDetail(client, req.user.id, id));
  successResponse(res, { payload: listing });
};

export const handleCreateListing = async (req, res) => {
  const data = matchedData(req, { locations: ['body'] });
  const saved = await withTx((client) => createListing(client, req.user.id, data));
  savedWithMasking(res, saved, 'Draft saved', 201);
};

export const handleUpdateListing = async (req, res) => {
  const { id } = matchedData(req, { locations: ['params'] });
  const changes = matchedData(req, { locations: ['body'] });
  const listing = await withTx((client) => changeListing(client, req.user.id, id, changes));
  successResponse(res, { message: 'Listing updated', payload: listing });
};

export const handleUpdateListingContent = async (req, res) => {
  const { id } = matchedData(req, { locations: ['params'] });
  const changes = matchedData(req, { locations: ['body'] });
  const saved = await withTx((client) =>
    changeListingContent(client, req.user.id, id, changes),
  );
  savedWithMasking(res, saved, 'Draft saved');
};

const stateHandler = (change, message) => async (req, res) => {
  const { id } = matchedData(req);
  const listing = await withTx((client) => change(client, req.user.id, id));
  successResponse(res, { message, payload: listing });
};

export const handleSubmitListing = stateHandler(submitListing, 'Listing submitted for review');
export const handlePauseListing = stateHandler(pauseListing, 'Listing paused');
export const handleResumeListing = stateHandler(resumeListing, 'Listing resumed');
export const handleArchiveListing = stateHandler(closeListing, 'Listing archived');

export const handleAdjustStock = async (req, res) => {
  const { id } = matchedData(req, { locations: ['params'] });
  const { delta } = matchedData(req, { locations: ['body'] });
  const result = await withTx((client) => adjustStock(client, req.user.id, id, delta));
  successResponse(res, { status: 201, message: 'Stock adjusted', payload: result });
};

export const handleListStockMovements = async (req, res) => {
  const { id, cursor = null, limit = DEFAULT_LIMIT } = matchedData(req);
  const rows = await withTx(async (client) => {
    await requireOwnListing(client, req.user.id, id);
    // One extra row tells whether there is a next page.
    return findStockMovements(client, req.user.id, id, { cursor, limit: limit + 1 });
  });
  const items = rows.slice(0, limit);
  successResponse(res, {
    payload: { items, next_cursor: rows.length > limit ? items.at(-1).id : null },
  });
};
