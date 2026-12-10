import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { countOffersOnRequest, findOffersOnRequest } from '../models/demandOfferModel.js';
import {
  buyerOwnsDemandRequest,
  countBuyerDemandRequests,
  countOpenDemandRequests,
  findBuyerDemandRequests,
  findOpenDemandRequests,
} from '../models/demandRequestModel.js';
import {
  closeRequest,
  createDemandRequest,
  demandRequestNotFound,
  getDemandRequest,
  removeRequestByStaff,
  requireFarmerProfile,
} from '../services/demandRequestService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

// FR-14d: the buyer is told when contact details were hidden.
export const handleCreateDemandRequest = async (req, res) => {
  const data = matchedData(req, { locations: ['body'] });
  const { request, wasMasked } = await withTx((client) =>
    createDemandRequest(client, req.user.id, data),
  );
  successResponse(res, {
    status: 201,
    message: wasMasked
      ? 'Demand request posted; contact details or links in the notes were hidden'
      : 'Demand request posted',
    payload: request,
  });
};

// FR-41b.
export const handleListOpenDemandRequests = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { districtId: data.district_id ?? null, cropId: data.crop_id ?? null };
  const payload = await withTx(async (client) => {
    await requireFarmerProfile(client, req.user.id);
    const total = await countOpenDemandRequests(client, filter);
    return pagedPayload(await findOpenDemandRequests(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

// FR-35b, FR-41d.
export const handleListOwnDemandRequests = async (req, res) => {
  const page = toPage(matchedData(req));
  const payload = await withTx(async (client) => {
    const total = await countBuyerDemandRequests(client, req.user.id);
    return pagedPayload(await findBuyerDemandRequests(client, req.user.id, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleGetDemandRequest = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getDemandRequest(client, req.user.id, id));
  successResponse(res, { payload });
};

export const handleCloseDemandRequest = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => closeRequest(client, req.user.id, id));
  successResponse(res, { message: 'Demand request closed', payload });
};

// FR-41d, FR-41f: the buyer of the request only.
export const handleListOffersOnRequest = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const payload = await withTx(async (client) => {
    if (!(await buyerOwnsDemandRequest(client, req.user.id, data.id))) {
      throw demandRequestNotFound();
    }
    const total = await countOffersOnRequest(client, req.user.id, data.id);
    return pagedPayload(await findOffersOnRequest(client, req.user.id, data.id, page), total, page);
  });
  successResponse(res, { payload });
};

// FR-41i.
export const handleRemoveDemandRequest = async (req, res) => {
  const { id, reason } = matchedData(req);
  const actor = { actorId: req.user.id, ip: req.ip ?? null };
  const payload = await withTx((client) => removeRequestByStaff(client, actor, id, reason));
  successResponse(res, { message: 'Demand request removed', payload });
};
