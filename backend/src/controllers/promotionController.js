import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { countPromotions, findPromotions } from '../models/promotionModel.js';
import { changePromotion, createPromotion } from '../services/promotionService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const actorOf = (req) => ({ actorId: req.user.id, ip: req.ip ?? null });

export const handleListPromotions = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { isActive: data.is_active ?? null };
  const payload = await withTx(async (client) => {
    const total = await countPromotions(client, filter);
    return pagedPayload(await findPromotions(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleCreatePromotion = async (req, res) => {
  const data = matchedData(req, { locations: ['body'] });
  const payload = await withTx((client) => createPromotion(client, data, actorOf(req)));
  successResponse(res, { status: 201, message: 'Promotion created', payload });
};

export const handleUpdatePromotion = async (req, res) => {
  const { id } = matchedData(req, { locations: ['params'] });
  const changes = matchedData(req, { locations: ['body'] });
  const payload = await withTx((client) => changePromotion(client, id, changes, actorOf(req)));
  successResponse(res, { message: 'Promotion updated', payload });
};
