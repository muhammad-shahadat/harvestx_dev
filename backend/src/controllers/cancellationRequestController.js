import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import {
  countCancellationRequests,
  findCancellationRequests,
} from '../models/cancellationRequestModel.js';
import {
  approveCancellationRequest,
  rejectCancellationRequest,
  requestCancellation,
} from '../services/cancellationRequestService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const actorOf = (req) => ({ actorId: req.user.id, ip: req.ip ?? null });

// FR-22b, FR-14.
export const handleCreateCancellationRequest = async (req, res) => {
  const { id, reason } = matchedData(req);
  const { cancellationRequest, order, wasMasked } = await withTx((client) =>
    requestCancellation(client, req.user.id, id, { reason }),
  );
  const message = wasMasked
    ? 'Cancellation requested; contact details or links in the reason were hidden'
    : 'Cancellation requested';
  successResponse(res, {
    status: 201,
    message,
    payload: { cancellation_request: cancellationRequest, order },
  });
};

// FR-22c. The waiting ones by default, oldest first.
export const handleListCancellationRequests = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { status: data.status ?? 'pending' };
  const payload = await withTx(async (client) => {
    const total = await countCancellationRequests(client, filter);
    return pagedPayload(await findCancellationRequests(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

// FR-22c, FR-25a, decision 14.
export const handleApproveCancellationRequest = async (req, res) => {
  const data = matchedData(req);
  const payload = await withTx((client) =>
    approveCancellationRequest(client, actorOf(req), data.id, {
      refundAmount: data.refund_amount,
      affectsProductValue: data.affects_product_value ?? true,
      note: data.note,
    }),
  );
  successResponse(res, { message: 'Cancellation approved; the order is cancelled', payload });
};

// FR-22c.
export const handleRejectCancellationRequest = async (req, res) => {
  const { id, note } = matchedData(req);
  const payload = await withTx((client) =>
    rejectCancellationRequest(client, actorOf(req), id, { note }),
  );
  successResponse(res, { message: 'Cancellation rejected; the order continues', payload });
};
