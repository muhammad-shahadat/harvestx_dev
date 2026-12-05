import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { countDeliveryRoutes, findDeliveryRoutes } from '../models/deliveryRouteModel.js';
import { countServiceAreas, findServiceAreas } from '../models/serviceAreaModel.js';
import {
  changeDeliveryRoute,
  changeServiceArea,
  createDeliveryRoute,
  createServiceArea,
} from '../services/deliveryCoverageService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const actorOf = (req) => ({ actorId: req.user.id, ip: req.ip ?? null });

export const handleListServiceAreas = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { districtId: data.district_id ?? null, isActive: data.is_active ?? null };
  const payload = await withTx(async (client) => {
    const total = await countServiceAreas(client, filter);
    return pagedPayload(await findServiceAreas(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleCreateServiceArea = async (req, res) => {
  const data = matchedData(req, { locations: ['body'] });
  const payload = await withTx((client) => createServiceArea(client, data, actorOf(req)));
  successResponse(res, { status: 201, message: 'Service area created', payload });
};

export const handleUpdateServiceArea = async (req, res) => {
  const { id } = matchedData(req, { locations: ['params'] });
  const changes = matchedData(req, { locations: ['body'] });
  const payload = await withTx((client) => changeServiceArea(client, id, changes, actorOf(req)));
  successResponse(res, { message: 'Service area updated', payload });
};

export const handleListDeliveryRoutes = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = {
    originDistrictId: data.origin_district_id ?? null,
    destinationDistrictId: data.destination_district_id ?? null,
    isActive: data.is_active ?? null,
  };
  const payload = await withTx(async (client) => {
    const total = await countDeliveryRoutes(client, filter);
    return pagedPayload(await findDeliveryRoutes(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleCreateDeliveryRoute = async (req, res) => {
  const data = matchedData(req, { locations: ['body'] });
  const payload = await withTx((client) => createDeliveryRoute(client, data, actorOf(req)));
  successResponse(res, { status: 201, message: 'Delivery route created', payload });
};

export const handleUpdateDeliveryRoute = async (req, res) => {
  const { id } = matchedData(req, { locations: ['params'] });
  const changes = matchedData(req, { locations: ['body'] });
  const payload = await withTx((client) => changeDeliveryRoute(client, id, changes, actorOf(req)));
  successResponse(res, { message: 'Delivery route updated', payload });
};
