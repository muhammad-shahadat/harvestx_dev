import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { countFarmerOffers, findFarmerOffers } from '../models/demandOfferModel.js';
import {
  createOffer,
  editOffer,
  getOffer,
  getOfferOrderDraft,
  linkOfferListing,
  removeOfferByStaff,
  withdrawOwnOffer,
} from '../services/demandOfferService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

// FR-14d: the farmer is told when contact details were hidden.
const maskedMessage = (message, wasMasked) =>
  wasMasked ? `${message}; contact details or links in the note were hidden` : message;

export const handleCreateOffer = async (req, res) => {
  const { id, ...data } = matchedData(req);
  const { offer, wasMasked } = await withTx((client) => createOffer(client, req.user.id, id, data));
  successResponse(res, {
    status: 201,
    message: maskedMessage('Offer sent', wasMasked),
    payload: offer,
  });
};

// FR-35a, FR-41f.
export const handleListOwnOffers = async (req, res) => {
  const page = toPage(matchedData(req));
  const payload = await withTx(async (client) => {
    const total = await countFarmerOffers(client, req.user.id);
    return pagedPayload(await findFarmerOffers(client, req.user.id, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleGetOffer = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getOffer(client, req.user.id, id));
  successResponse(res, { payload });
};

export const handleEditOffer = async (req, res) => {
  const { id, ...data } = matchedData(req);
  const { offer, wasMasked } = await withTx((client) => editOffer(client, req.user.id, id, data));
  successResponse(res, { message: maskedMessage('Offer updated', wasMasked), payload: offer });
};

export const handleWithdrawOffer = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => withdrawOwnOffer(client, req.user.id, id));
  successResponse(res, { message: 'Offer withdrawn', payload });
};

export const handleLinkOfferListing = async (req, res) => {
  const { id, listing_id: listingId } = matchedData(req);
  const payload = await withTx((client) => linkOfferListing(client, req.user.id, id, listingId));
  successResponse(res, { message: 'Listing linked', payload });
};

export const handleGetOfferOrderDraft = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getOfferOrderDraft(client, req.user.id, id));
  successResponse(res, { payload });
};

// FR-41i.
export const handleRemoveOffer = async (req, res) => {
  const { id, reason } = matchedData(req);
  const actor = { actorId: req.user.id, ip: req.ip ?? null };
  const payload = await withTx((client) => removeOfferByStaff(client, actor, id, reason));
  successResponse(res, { message: 'Offer removed', payload });
};
