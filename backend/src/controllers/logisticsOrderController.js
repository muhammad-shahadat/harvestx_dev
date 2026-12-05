import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import {
  countLogisticsOrders,
  findLogisticsOrders,
  findOrderContacts,
} from '../models/logisticsOrderModel.js';
import { presentLogisticsOrder, setDeliveryPlan } from '../services/deliveryPlanService.js';
import { orderNotFound } from '../services/deliveryRules.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const DEFAULT_STAGE = 'awaiting_plan';

// FR-35d, FR-26c, FR-27a.
export const handleListLogisticsOrders = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const stage = data.stage ?? DEFAULT_STAGE;
  const payload = await withTx(async (client) => {
    const total = await countLogisticsOrders(client, stage);
    const rows = await findLogisticsOrders(client, stage, page);
    return pagedPayload(rows.map(presentLogisticsOrder), total, page);
  });
  successResponse(res, { payload });
};

// FR-1f, FR-27a, FR-29c.
export const handleGetOrderContacts = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => findOrderContacts(client, id));
  if (!payload) {
    throw orderNotFound();
  }
  successResponse(res, { payload });
};

// FR-26c, FR-23a, decision 13.
export const handleSetDeliveryPlan = async (req, res) => {
  const data = matchedData(req);
  const payload = await withTx((client) =>
    setDeliveryPlan(client, { actorId: req.user.id, ip: req.ip ?? null }, data.id, {
      deliveryCharge: data.delivery_charge,
      pickupWindowStart: data.pickup_window_start,
      pickupWindowEnd: data.pickup_window_end,
      deliveryWindowStart: data.delivery_window_start,
      deliveryWindowEnd: data.delivery_window_end,
    }),
  );
  successResponse(res, { message: 'Delivery plan set', payload });
};
