import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import {
  countDeliveryPartners,
  findDeliveryPartners,
  insertDeliveryPartner,
  updateDeliveryPartner,
} from '../models/deliveryPartnerModel.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

// FR-27b.
export const handleListDeliveryPartners = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { isActive: data.is_active ?? null };
  const payload = await withTx(async (client) => {
    const total = await countDeliveryPartners(client, filter);
    return pagedPayload(await findDeliveryPartners(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleCreateDeliveryPartner = async (req, res) => {
  const data = matchedData(req, { locations: ['body'] });
  const payload = await withTx((client) =>
    insertDeliveryPartner(
      client,
      {
        name: data.name,
        contact_phone: data.contact_phone,
        vehicle_type: data.vehicle_type ?? null,
        vehicle_reg: data.vehicle_reg ?? null,
        notes: data.notes ?? null,
      },
      req.user.id,
    ),
  );
  successResponse(res, { status: 201, message: 'Delivery partner added', payload });
};

export const handleUpdateDeliveryPartner = async (req, res) => {
  const { id } = matchedData(req, { locations: ['params'] });
  const changes = matchedData(req, { locations: ['body'] });
  const payload = await withTx((client) => updateDeliveryPartner(client, id, changes));
  if (!payload) {
    throw createHttpError(404, 'Delivery partner not found', {
      code: 'DELIVERY_PARTNER_NOT_FOUND',
    });
  }
  successResponse(res, { message: 'Delivery partner updated', payload });
};
