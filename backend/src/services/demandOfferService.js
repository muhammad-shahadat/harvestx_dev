// FR-41c to FR-41i, FR-19b. Every function runs inside the caller's transaction and takes the
// acting user's id from req.user. Where both rows are locked, the request comes before the offer.
import createHttpError from 'http-errors';
import { DEMAND_NOTIFICATIONS, OFFER_MASKING_CONTEXT } from '../config/demand.js';
import { QUANTITY_MAX } from '../config/orders.js';
import { insertAuditEntry } from '../models/auditModel.js';
import {
  convertOfferToUnit,
  findFarmerOfferDemandId,
  findOfferForBuyer,
  findOfferForParty,
  findOfferForStaff,
  insertOffer,
  isDateNotPast,
  lockOfferForFarmer,
  lockOfferForStaff,
  removeOffer,
  updateOffer,
  withdrawOffer,
} from '../models/demandOfferModel.js';
import { lockDemandRequestForOffer } from '../models/demandRequestModel.js';
import { findLiveListingTerms } from '../models/listingBrowseModel.js';
import { findLinkableListing } from '../models/listingModel.js';
import { insertMaskingEvent } from '../models/maskingEventModel.js';
import { isBlockedBetween } from '../models/userBlockModel.js';
import { MONEY_MAX } from '../utils/decimalText.js';
import { maskText } from '../utils/mask.js';
import {
  demandRequestNotFound,
  demandRequestNotOpen,
  invalidField,
  requireFarmerProfile,
  requireUnit,
} from './demandRequestService.js';
import { notifyUser } from './notificationService.js';

export const offerNotFound = () =>
  createHttpError(404, 'Offer not found', { code: 'OFFER_NOT_FOUND' });

export const offerListingRequired = () =>
  createHttpError(409, 'The farmer has not linked a listing to this offer yet', {
    code: 'OFFER_LISTING_REQUIRED',
  });

export const listingNotAvailable = () =>
  createHttpError(409, 'This listing is not available for orders now', {
    code: 'LISTING_NOT_AVAILABLE',
  });

const conflict = (code, message) => createHttpError(409, message, { code });

// Why an offer that must still be `active` is not.
const notEditable = (status) =>
  status === 'locked'
    ? conflict('OFFER_LOCKED', 'The buyer has started a chat or order from this offer')
    : conflict('OFFER_NOT_ACTIVE', 'This offer is withdrawn or removed');

export const getOffer = async (client, userId, offerId) => {
  const offer = await findOfferForParty(client, userId, offerId);
  if (!offer) {
    throw offerNotFound();
  }
  return offer;
};

// FR-41c, FR-19b: only the farmer's own approved listing, of the crop that was asked for.
const requireLinkableListing = async (client, farmerId, listingId, cropId) => {
  const listing = await findLinkableListing(client, farmerId, listingId);
  if (!listing) {
    throw createHttpError(404, 'Listing not found', { code: 'LISTING_NOT_FOUND' });
  }
  const refuse = (code, message) =>
    createHttpError(422, message, { code, errors: [{ field: 'listing_id', message }] });
  if (!listing.is_approved) {
    throw refuse('LISTING_NOT_APPROVED', 'Only an approved listing can be linked');
  }
  if (listing.crop_id !== cropId) {
    throw refuse('LISTING_CROP_MISMATCH', 'This listing is for a different crop');
  }
};

const requireAvailableOn = async (client, date) => {
  if (!(await isDateNotPast(client, date))) {
    throw invalidField('available_on', 'The available date cannot be before today');
  }
};

// FR-14c, FR-41h: masked before it is stored.
const maskNote = (note) => (note ? maskText(note) : { text: null, kinds: [] });

const recordMasking = async (client, farmerId, offerId, kinds) => {
  if (kinds.length > 0) {
    await insertMaskingEvent(client, {
      userId: farmerId,
      context: OFFER_MASKING_CONTEXT,
      sourceId: offerId,
      kinds,
    });
  }
};

const tellBuyer = (client, buyerId, type, demandId, offerId) =>
  notifyUser(client, {
    userId: buyerId,
    type,
    params: { demand_id: demandId, offer_id: offerId },
    entityType: 'demand_offer',
    entityId: offerId,
  });

// FR-41c, FR-41g, FR-41h, FR-2e.
export const createOffer = async (client, farmerId, demandId, data) => {
  await requireFarmerProfile(client, farmerId);
  const request = await lockDemandRequestForOffer(client, demandId);
  if (!request || request.status === 'removed' || !request.buyer_can_trade) {
    throw demandRequestNotFound();
  }
  if (!request.is_open) {
    throw demandRequestNotOpen();
  }
  // FR-15c: the same answer whoever blocked whom.
  if (await isBlockedBetween(client, farmerId, request.buyer_id)) {
    throw createHttpError(403, 'You cannot send an offer to this buyer', { code: 'OFFER_BLOCKED' });
  }
  await requireUnit(client, data.unit_id);
  await requireAvailableOn(client, data.available_on);
  const listingId = data.listing_id ?? null;
  if (listingId) {
    await requireLinkableListing(client, farmerId, listingId, request.crop_id);
  }

  const masked = maskNote(data.note);
  const id = await insertOffer(client, farmerId, demandId, {
    quantity: data.quantity,
    unitId: data.unit_id,
    pricePerUnit: data.price_per_unit,
    availableOn: data.available_on,
    listingId,
    note: masked.text,
  });
  if (!id) {
    throw conflict('OFFER_ALREADY_EXISTS', 'You already have an offer on this request');
  }
  await recordMasking(client, farmerId, id, masked.kinds);
  await tellBuyer(client, request.buyer_id, DEMAND_NOTIFICATIONS.offerReceived, demandId, id);
  return { offer: await getOffer(client, farmerId, id), wasMasked: masked.kinds.length > 0 };
};

// Locks the request, then the offer, and returns both. Another farmer's offer is not found.
const lockOwnOffer = async (client, farmerId, offerId) => {
  const demandId = await findFarmerOfferDemandId(client, farmerId, offerId);
  if (!demandId) {
    throw offerNotFound();
  }
  const request = await lockDemandRequestForOffer(client, demandId);
  const offer = await lockOfferForFarmer(client, farmerId, offerId);
  return { request, offer };
};

// FR-41c, FR-41h. Only while `active`; a closed or expired request takes no new terms either
// (FR-41g).
export const editOffer = async (client, farmerId, offerId, data) => {
  const { request, offer } = await lockOwnOffer(client, farmerId, offerId);
  if (offer.status !== 'active') {
    throw notEditable(offer.status);
  }
  if (!request.is_open) {
    throw demandRequestNotOpen();
  }
  if (data.unit_id !== undefined) {
    await requireUnit(client, data.unit_id);
  }
  if (data.available_on !== undefined) {
    await requireAvailableOn(client, data.available_on);
  }
  if (data.listing_id) {
    await requireLinkableListing(client, farmerId, data.listing_id, request.crop_id);
  }

  const masked = data.note === undefined ? null : maskNote(data.note);
  await updateOffer(client, farmerId, offerId, {
    quantity: data.quantity,
    unitId: data.unit_id,
    pricePerUnit: data.price_per_unit,
    availableOn: data.available_on,
    listingId: data.listing_id,
    note: masked?.text,
  });
  const kinds = masked?.kinds ?? [];
  await recordMasking(client, farmerId, offerId, kinds);
  await tellBuyer(
    client,
    request.buyer_id,
    DEMAND_NOTIFICATIONS.offerUpdated,
    offer.demand_id,
    offerId,
  );
  return { offer: await getOffer(client, farmerId, offerId), wasMasked: kinds.length > 0 };
};

// FR-41c.
export const withdrawOwnOffer = async (client, farmerId, offerId) => {
  const withdrawn = await withdrawOffer(client, farmerId, offerId);
  if (!withdrawn) {
    const current = await findOfferForParty(client, farmerId, offerId);
    // The buyer of the request may read the offer but does not own it.
    throw current?.my_role === 'farmer' ? notEditable(current.status) : offerNotFound();
  }
  await tellBuyer(
    client,
    withdrawn.buyer_id,
    DEMAND_NOTIFICATIONS.offerWithdrawn,
    withdrawn.demand_id,
    offerId,
  );
  return getOffer(client, farmerId, offerId);
};

// FR-19b, FR-41e: a buyer who locked an offer without a listing can order only once one is linked.
// Linking is allowed whatever became of the request (FR-41g: existing chats are unaffected).
export const linkOfferListing = async (client, farmerId, offerId, listingId) => {
  const { request, offer } = await lockOwnOffer(client, farmerId, offerId);
  if (offer.status !== 'locked') {
    throw offer.status === 'active'
      ? conflict('OFFER_NOT_LOCKED', 'Edit the offer to link a listing')
      : notEditable(offer.status);
  }
  if (offer.listing_id) {
    throw conflict('OFFER_LISTING_ALREADY_LINKED', 'This offer already has a listing');
  }
  await requireLinkableListing(client, farmerId, listingId, request.crop_id);
  await updateOffer(client, farmerId, offerId, { listingId });
  await tellBuyer(
    client,
    request.buyer_id,
    DEMAND_NOTIFICATIONS.offerListingLinked,
    offer.demand_id,
    offerId,
  );
  return getOffer(client, farmerId, offerId);
};

// Decision 12: the offered quantity and price in the listing's unit, which is the order's unit.
export const offerInListingUnit = (client, buyerId, offerId, unitId) =>
  convertOfferToUnit(client, buyerId, offerId, unitId, {
    maxQuantity: QUANTITY_MAX,
    maxPrice: MONEY_MAX,
  });

// FR-19b, FR-41e: prefill for POST /orders. Only the buyer of the request finds the offer.
export const getOfferOrderDraft = async (client, buyerId, offerId) => {
  const offer = await findOfferForBuyer(client, buyerId, offerId);
  if (!offer) {
    throw offerNotFound();
  }
  if (!offer.listing_id) {
    throw offerListingRequired();
  }
  const listing = await findLiveListingTerms(client, offer.listing_id);
  if (!listing || listing.farmer_id !== offer.farmer_id) {
    throw listingNotAvailable();
  }
  const converted = await offerInListingUnit(client, buyerId, offerId, listing.unit_id);
  const { farmer_id: farmerId, id, ...terms } = listing;
  return {
    offer_id: offer.id,
    demand_id: offer.demand_id,
    listing_id: id,
    farmer_id: farmerId,
    ...terms,
    offer: {
      quantity: offer.quantity,
      unit_id: offer.unit_id,
      unit_code: offer.unit_code,
      price_per_unit: offer.price_per_unit,
      available_on: offer.available_on,
    },
    quantity: converted.quantity,
    proposed_price: converted.price_per_unit,
    requested_delivery_date: null,
  };
};

// FR-41i, FR-36h.
export const removeOfferByStaff = async (client, actor, offerId, reason) => {
  const offer = await lockOfferForStaff(client, offerId);
  if (!offer) {
    throw offerNotFound();
  }
  if (offer.status === 'removed') {
    throw conflict('OFFER_ALREADY_REMOVED', 'This offer is already removed');
  }
  await removeOffer(client, offerId);
  await insertAuditEntry(client, {
    actorId: actor.actorId,
    ip: actor.ip,
    action: 'demand_offer.remove',
    entityType: 'demand_offer',
    entityId: offerId,
    reason,
    oldValues: { status: offer.status },
    newValues: { status: 'removed' },
  });
  await notifyUser(client, {
    userId: offer.farmer_id,
    type: DEMAND_NOTIFICATIONS.offerRemoved,
    params: { demand_id: offer.demand_id, offer_id: offerId, reason },
    entityType: 'demand_offer',
    entityId: offerId,
  });
  return findOfferForStaff(client, offerId);
};
