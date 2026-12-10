import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { approveExcess, declineExcess } from '../services/quantityAdjustmentService.js';
import { successResponse } from '../utils/response.js';

// FR-28e, decision 5: the buyer then pays the difference through POST /orders/:id/payments.
export const handleApproveQuantityAdjustment = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => approveExcess(client, req.user.id, id));
  successResponse(res, {
    message: 'Extra quantity approved; pay the difference before it ships',
    payload,
  });
};

// FR-28e: only the ordered quantity ships.
export const handleDeclineQuantityAdjustment = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => declineExcess(client, req.user.id, id));
  successResponse(res, {
    message: 'Extra quantity declined; only the ordered quantity ships',
    payload,
  });
};
