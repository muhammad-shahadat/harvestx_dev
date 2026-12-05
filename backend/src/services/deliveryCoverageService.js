// FR-26a, FR-26b, FR-38a. Every function runs inside the caller's transaction.
import createHttpError from 'http-errors';
import {
  DELIVERY_ROUTE_FIELDS,
  findDeliveryRouteById,
  findRouteSupport,
  insertDeliveryRoute,
  lockDeliveryRouteById,
  updateDeliveryRoute,
} from '../models/deliveryRouteModel.js';
import { districtExists, upazilaBelongsToDistrict } from '../models/masterDataModel.js';
import {
  findServiceAreaById,
  insertServiceArea,
  lockServiceAreaById,
  SERVICE_AREA_FIELDS,
  updateServiceArea,
} from '../models/serviceAreaModel.js';
import { auditChange, changedValues } from './auditService.js';

const REASON_MESSAGES = {
  PICKUP_AREA_NOT_COVERED: 'Pickup is not offered where this listing is',
  DELIVERY_AREA_NOT_COVERED: 'Delivery is not offered to this address',
  ROUTE_NOT_SUPPORTED: 'There is no delivery route between these districts',
};

// `origin` and `destination` each carry district_id and upazila_id. The answer names every
// reason at once, so the buyer learns the whole story before ordering (FR-26b).
export const checkRoute = async (client, origin, destination) => {
  const support = await findRouteSupport(client, { origin, destination });
  const reasons = [];
  if (!support.pickup_covered) {
    reasons.push('PICKUP_AREA_NOT_COVERED');
  }
  if (!support.delivery_covered) {
    reasons.push('DELIVERY_AREA_NOT_COVERED');
  }
  if (!support.route_active) {
    reasons.push('ROUTE_NOT_SUPPORTED');
  }
  return {
    supported: reasons.length === 0,
    reasons,
    // A guide only: operations set the real charge for each order (FR-26c).
    delivery_fee_guide: support.base_fee,
  };
};

export const routeErrors = (reasons) =>
  reasons.map((reason) => ({ field: 'address_id', message: REASON_MESSAGES[reason] }));

const validationFailed = (errors) =>
  createHttpError(422, 'Validation failed', { code: 'VALIDATION_FAILED', errors });

const checkPlace = async (client, districtField, districtId, upazilaId = null) => {
  if (!(await districtExists(client, districtId))) {
    return [{ field: districtField, message: 'District not found' }];
  }
  if (upazilaId !== null && !(await upazilaBelongsToDistrict(client, upazilaId, districtId))) {
    return [{ field: 'upazila_id', message: 'Upazila not found in this district' }];
  }
  return [];
};

const pick = (row, fields) => Object.fromEntries(fields.map((field) => [field, row[field]]));

export const createServiceArea = async (client, data, actor) => {
  const area = {
    district_id: data.district_id,
    upazila_id: data.upazila_id ?? null,
    supports_pickup: data.supports_pickup ?? true,
    supports_delivery: data.supports_delivery ?? true,
    is_active: data.is_active ?? true,
  };
  const errors = await checkPlace(client, 'district_id', area.district_id, area.upazila_id);
  if (errors.length > 0) {
    throw validationFailed(errors);
  }
  const id = await insertServiceArea(client, area);
  if (!id) {
    throw createHttpError(409, 'This place already has a service area', {
      code: 'SERVICE_AREA_EXISTS',
    });
  }
  await auditChange(client, actor, {
    action: 'service_area.create',
    entityType: 'service_area',
    entityId: id,
    newValues: area,
  });
  return findServiceAreaById(client, id);
};

export const changeServiceArea = async (client, id, changes, actor) => {
  const before = await lockServiceAreaById(client, id);
  if (!before) {
    throw createHttpError(404, 'Service area not found', { code: 'SERVICE_AREA_NOT_FOUND' });
  }
  await updateServiceArea(client, id, changes);
  const after = await findServiceAreaById(client, id);
  const changed = changedValues(before, after, SERVICE_AREA_FIELDS);
  if (changed) {
    await auditChange(client, actor, {
      action: 'service_area.update',
      entityType: 'service_area',
      entityId: id,
      ...changed,
    });
  }
  return after;
};

export const createDeliveryRoute = async (client, data, actor) => {
  const route = {
    origin_district_id: data.origin_district_id,
    destination_district_id: data.destination_district_id,
    is_active: data.is_active ?? true,
    base_fee: data.base_fee ?? null,
  };
  const errors = [
    ...(await checkPlace(client, 'origin_district_id', route.origin_district_id)),
    ...(await checkPlace(client, 'destination_district_id', route.destination_district_id)),
  ];
  if (errors.length > 0) {
    throw validationFailed(errors);
  }
  const id = await insertDeliveryRoute(client, route);
  if (!id) {
    throw createHttpError(409, 'This route already exists', { code: 'DELIVERY_ROUTE_EXISTS' });
  }
  const created = await findDeliveryRouteById(client, id);
  await auditChange(client, actor, {
    action: 'delivery_route.create',
    entityType: 'delivery_route',
    entityId: id,
    newValues: pick(created, [
      'origin_district_id',
      'destination_district_id',
      ...DELIVERY_ROUTE_FIELDS,
    ]),
  });
  return created;
};

export const changeDeliveryRoute = async (client, id, changes, actor) => {
  const before = await lockDeliveryRouteById(client, id);
  if (!before) {
    throw createHttpError(404, 'Delivery route not found', { code: 'DELIVERY_ROUTE_NOT_FOUND' });
  }
  await updateDeliveryRoute(client, id, changes);
  const after = await findDeliveryRouteById(client, id);
  const changed = changedValues(before, after, DELIVERY_ROUTE_FIELDS);
  if (changed) {
    await auditChange(client, actor, {
      action: 'delivery_route.update',
      entityType: 'delivery_route',
      entityId: id,
      ...changed,
    });
  }
  return after;
};
