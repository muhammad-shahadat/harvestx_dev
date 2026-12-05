import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { countPartyOrders, findPartyOrders } from '../models/orderModel.js';
import { findPartyHistory } from '../models/orderStatusHistoryModel.js';
import {
  checkDelivery,
  createOrder,
  getOrder,
  getOrderPolicies,
  presentOrderSummary,
} from '../services/orderService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const DEFAULT_HISTORY_LIMIT = 50;

// FR-26a, FR-26b.
export const handleCheckDelivery = async (req, res) => {
  const { id, address_id: addressId } = matchedData(req);
  const payload = await withTx((client) => checkDelivery(client, req.user.id, id, addressId));
  successResponse(res, { payload });
};

// FR-19, FR-20a. FR-14d: the buyer is told when contact details in the note were hidden.
export const handleCreateOrder = async (req, res) => {
  const data = matchedData(req, { locations: ['body'] });
  const { order, wasMasked } = await withTx((client) => createOrder(client, req.user.id, data));
  successResponse(res, {
    status: 201,
    message: wasMasked
      ? 'Order requested; contact details or links in the note were hidden'
      : 'Order requested',
    payload: order,
  });
};

// FR-21b, FR-35a, FR-35b: own orders only, as buyer or as farmer.
export const handleListOrders = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { status: data.status ?? null };
  const payload = await withTx(async (client) => {
    const total = await countPartyOrders(client, req.user.id, filter);
    const rows = await findPartyOrders(client, req.user.id, filter, page);
    return pagedPayload(rows.map(presentOrderSummary), total, page);
  });
  successResponse(res, { payload });
};

export const handleGetOrder = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getOrder(client, req.user.id, id));
  successResponse(res, { payload });
};

// FR-21c. Oldest first; `cursor` is the last id the caller has.
export const handleGetOrderHistory = async (req, res) => {
  const { id, cursor = null, limit = DEFAULT_HISTORY_LIMIT } = matchedData(req);
  const rows = await withTx(async (client) => {
    // An outsider and a missing order look the same (FR-40g).
    await getOrder(client, req.user.id, id);
    return findPartyHistory(client, req.user.id, id, { cursor, limit: limit + 1 });
  });
  const items = rows.slice(0, limit);
  successResponse(res, {
    payload: { items, next_cursor: rows.length > limit ? items.at(-1).id : null },
  });
};

export const handleGetOrderPolicies = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getOrderPolicies(client, req.user.id, id));
  successResponse(res, { payload });
};
