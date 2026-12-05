import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { countLatePayments, findLatePayments } from '../models/paymentModel.js';
import { reinstateLatePayment } from '../services/paymentService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const actorOf = (req) => ({ actorId: req.user.id, ip: req.ip ?? null });

// FR-24d, FR-35c. Newest first; `late_resolution` narrows the queue, such as to refund_required.
export const handleListLatePayments = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { resolution: data.late_resolution ?? null };
  const payload = await withTx(async (client) => {
    const total = await countLatePayments(client, filter);
    return pagedPayload(await findLatePayments(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

// FR-24d, FR-36h.
export const handleReinstatePayment = async (req, res) => {
  const { id, reason } = matchedData(req);
  const payload = await withTx((client) =>
    reinstateLatePayment(client, actorOf(req), id, { reason }),
  );
  successResponse(res, { message: 'Order reinstated; stock reserved', payload });
};
