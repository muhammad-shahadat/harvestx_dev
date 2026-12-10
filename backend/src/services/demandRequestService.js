// FR-41a, FR-41b, FR-41d, FR-41g, FR-41i. Every function runs inside the caller's transaction and
// takes the acting user's id from req.user.
import createHttpError from 'http-errors';
import { DEMAND_MASKING_CONTEXT, DEMAND_NOTIFICATIONS } from '../config/demand.js';
import { insertAuditEntry } from '../models/auditModel.js';
import { removeLiveOffersOnRequest } from '../models/demandOfferModel.js';
import {
  buyerOwnsDemandRequest,
  closeDemandRequest,
  findDemandRequestForStaff,
  findVisibleDemandRequest,
  insertDemandRequest,
  lockDemandRequestForStaff,
  removeDemandRequest,
} from '../models/demandRequestModel.js';
import { insertMaskingEvent } from '../models/maskingEventModel.js';
import { isActiveCrop, isActiveUnit } from '../models/masterDataModel.js';
import { findBuyerProfile, findFarmerProfile } from '../models/profileModel.js';
import { maskText } from '../utils/mask.js';
import { requireMatchingUpazila } from './addressService.js';
import { notifyUser } from './notificationService.js';

export const demandRequestNotFound = () =>
  createHttpError(404, 'Demand request not found', { code: 'DEMAND_REQUEST_NOT_FOUND' });

export const demandRequestNotOpen = () =>
  createHttpError(409, 'This request is no longer open', { code: 'DEMAND_REQUEST_NOT_OPEN' });

export const invalidField = (field, message) =>
  createHttpError(422, 'Validation failed', {
    code: 'VALIDATION_FAILED',
    errors: [{ field, message }],
  });

export const requireUnit = async (client, unitId) => {
  if (!(await isActiveUnit(client, unitId))) {
    throw invalidField('unit_id', 'This unit is not available');
  }
};

export const requireFarmerProfile = async (client, farmerId) => {
  if (!(await findFarmerProfile(client, farmerId))) {
    throw createHttpError(403, 'Only verified farmers can use demand requests', {
      code: 'FARMER_PROFILE_REQUIRED',
    });
  }
};

export const getDemandRequest = async (client, userId, demandId) => {
  const request = await findVisibleDemandRequest(client, userId, demandId);
  if (!request) {
    throw demandRequestNotFound();
  }
  return request;
};

// FR-4d, FR-41a, FR-41h, FR-14c.
export const createDemandRequest = async (client, buyerId, data) => {
  if (!(await findBuyerProfile(client, buyerId))) {
    throw createHttpError(403, 'Only approved buyers can post demand requests', {
      code: 'BUYER_PROFILE_REQUIRED',
    });
  }
  if (!(await isActiveCrop(client, data.crop_id))) {
    throw invalidField('crop_id', 'This crop is not available');
  }
  await requireUnit(client, data.unit_id);
  await requireMatchingUpazila(client, data.upazila_id, data.district_id);

  // Masked before it is stored; the raw notes are never written anywhere.
  const masked = data.notes ? maskText(data.notes) : { text: null, kinds: [] };
  const id = await insertDemandRequest(client, buyerId, {
    cropId: data.crop_id,
    quantity: data.quantity,
    unitId: data.unit_id,
    districtId: data.district_id,
    upazilaId: data.upazila_id,
    requiredBy: data.required_by,
    maxPricePerUnit: data.max_price_per_unit ?? null,
    notes: masked.text,
  });
  if (!id) {
    throw invalidField('required_by', 'The required-by date cannot be before today');
  }
  if (masked.kinds.length > 0) {
    await insertMaskingEvent(client, {
      userId: buyerId,
      context: DEMAND_MASKING_CONTEXT,
      sourceId: id,
      kinds: masked.kinds,
    });
  }
  return {
    request: await getDemandRequest(client, buyerId, id),
    wasMasked: masked.kinds.length > 0,
  };
};

// FR-41g: chats and orders made from its offers go on.
export const closeRequest = async (client, buyerId, demandId) => {
  if (!(await closeDemandRequest(client, buyerId, demandId))) {
    throw (await buyerOwnsDemandRequest(client, buyerId, demandId))
      ? demandRequestNotOpen()
      : demandRequestNotFound();
  }
  return getDemandRequest(client, buyerId, demandId);
};

// FR-41i, FR-36h.
export const removeRequestByStaff = async (client, actor, demandId, reason) => {
  const request = await lockDemandRequestForStaff(client, demandId);
  if (!request) {
    throw demandRequestNotFound();
  }
  if (request.status === 'removed') {
    throw createHttpError(409, 'This request is already removed', {
      code: 'DEMAND_REQUEST_ALREADY_REMOVED',
    });
  }
  await removeDemandRequest(client, demandId, actor.actorId);
  const offers = await removeLiveOffersOnRequest(client, demandId);
  await insertAuditEntry(client, {
    actorId: actor.actorId,
    ip: actor.ip,
    action: 'demand_request.remove',
    entityType: 'demand_request',
    entityId: demandId,
    reason,
    oldValues: { status: request.status },
    newValues: { status: 'removed', removed_offer_ids: offers.map((offer) => offer.id) },
  });
  await notifyUser(client, {
    userId: request.buyer_id,
    type: DEMAND_NOTIFICATIONS.requestRemoved,
    params: { demand_id: demandId, reason },
    entityType: 'demand_request',
    entityId: demandId,
  });
  // The reason is about the buyer's request, so the farmers are only told their offer is gone.
  for (const offer of offers) {
    await notifyUser(client, {
      userId: offer.farmer_id,
      type: DEMAND_NOTIFICATIONS.offerRemoved,
      params: { demand_id: demandId, offer_id: offer.id },
      entityType: 'demand_offer',
      entityId: offer.id,
    });
  }
  return findDemandRequestForStaff(client, demandId);
};
