import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { countAdminOrders, findAdminOrders } from '../models/orderModel.js';
import { cancelOrderAsStaff } from '../services/orderLifecycleService.js';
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

// FR-2f, FR-36e, FR-25a.
export const handleAdminCancelOrder = async (req, res) => {
  const data = matchedData(req);
  const payload = await withTx((client) =>
    cancelOrderAsStaff(client, { actorId: req.user.id, ip: req.ip ?? null }, data.id, {
      reason: data.reason,
      refundAmount: data.refund_amount ?? null,
      affectsProductValue: data.affects_product_value ?? true,
    }),
  );
  successResponse(res, { message: 'Order cancelled', payload });
};

export const handleGetAdminOrder = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getOrderForStaff(client, id));
  successResponse(res, { payload });
};
