import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { countAdminOrders, findAdminOrders } from '../models/orderModel.js';
import { getOrderForStaff } from '../services/orderService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

// FR-2f, FR-36e.
export const handleListAdminOrders = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = {
    orderStatus: data.order_status ?? null,
    paymentStatus: data.payment_status ?? null,
    userId: data.user_id ?? null,
    orderNumber: data.order_number ?? null,
  };
  const payload = await withTx(async (client) => {
    const total = await countAdminOrders(client, filter);
    return pagedPayload(await findAdminOrders(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleGetAdminOrder = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getOrderForStaff(client, id));
  successResponse(res, { payload });
};
