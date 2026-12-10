import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { countPartyOrders, findPartyOrders } from '../models/orderModel.js';
import { findPartyHistory } from '../models/orderStatusHistoryModel.js';
import { getCheckout } from '../services/checkoutService.js';
import {
  checkDelivery,
  createOrder,
  getOrder,
  getOrderPolicies,
  presentOrderSummary,
} from '../services/orderService.js';
import {
  acceptOrder,
  cancelOrder,
  confirmChanges,
  declineChanges,
  proposeChanges,
  rejectOrder,
} from '../services/orderLifecycleService.js';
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

// FR-14d: the sender is told when contact details in their reason were hidden.
const maskedMessage = (message, wasMasked) =>
  wasMasked ? `${message}; contact details or links in the reason were hidden` : message;

// FR-20b, FR-20e.
export const handleAcceptOrder = async (req, res) => {
  const { id, policy_versions: policyVersions } = matchedData(req);
  const payload = await withTx((client) =>
    acceptOrder(client, req.user.id, id, { policyVersions }),
  );
  successResponse(res, { message: 'Order accepted; stock reserved', payload });
};

export const handleRejectOrder = async (req, res) => {
  const { id, reason = null } = matchedData(req);
  const { order, wasMasked } = await withTx((client) =>
    rejectOrder(client, req.user.id, id, { reason }),
  );
  successResponse(res, { message: maskedMessage('Order rejected', wasMasked), payload: order });
};

// FR-20b, FR-20d.
export const handleProposeChanges = async (req, res) => {
  const data = matchedData(req);
  const payload = await withTx((client) =>
    proposeChanges(client, req.user.id, data.id, {
      quantity: data.quantity,
      unit_price: data.unit_price,
      delivery_date: data.delivery_date,
      policyVersions: data.policy_versions,
    }),
  );
  successResponse(res, { message: 'Changes proposed', payload });
};

export const handleConfirmChanges = async (req, res) => {
  const { id, proposal_id: proposalId } = matchedData(req);
  const payload = await withTx((client) =>
    confirmChanges(client, req.user.id, id, { proposalId }),
  );
  successResponse(res, { message: 'Changes confirmed; stock reserved', payload });
};

export const handleDeclineChanges = async (req, res) => {
  const { id, proposal_id: proposalId, reason = null } = matchedData(req);
  const { order, wasMasked } = await withTx((client) =>
    declineChanges(client, req.user.id, id, { proposalId, reason }),
  );
  successResponse(res, {
    message: maskedMessage('Changes declined; the order is cancelled', wasMasked),
    payload: order,
  });
};

// FR-22b.
export const handleCancelOrder = async (req, res) => {
  const { id, reason = null } = matchedData(req);
  const { order, wasMasked } = await withTx((client) =>
    cancelOrder(client, req.user.id, id, { reason }),
  );
  successResponse(res, { message: maskedMessage('Order cancelled', wasMasked), payload: order });
};

// FR-23a to FR-23d.
export const handleGetCheckout = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getCheckout(client, req.user.id, id));
  successResponse(res, { payload });
};

export const handleGetOrderPolicies = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getOrderPolicies(client, req.user.id, id));
  successResponse(res, { payload });
};
