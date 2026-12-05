import { matchedData } from 'express-validator';
import {
  DELIVERY_UPLOAD_FOLDER,
  EVIDENCE_FIELD,
  FILE_PROOF_METHODS,
  PROOF_FIELD,
} from '../config/delivery.js';
import { withTx } from '../config/db.js';
import { countShipments, findShipments } from '../models/shipmentModel.js';
import {
  getPartyShipment,
  getShipmentForStaff,
  issueReceiptCode,
  prepareFailedAttempt,
  prepareReceiptProof,
  recordFailedAttempt,
  recordReceiptProof,
  resolveShipmentException,
  updateShipmentStatus,
} from '../services/shipmentService.js';
import { checkDocuments, withUploadedImages } from '../services/uploadService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const actorOf = (req) => ({ actorId: req.user.id, ip: req.ip ?? null });

const withMaskNote = (message, wasMasked) =>
  wasMasked ? `${message}; contact details in the reason were hidden` : message;

// FR-29a, FR-35d.
export const handleListShipments = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = {
    status: data.status ?? null,
    runId: data.run_id ?? null,
    orderStatus: data.order_status ?? null,
  };
  const payload = await withTx(async (client) => {
    const total = await countShipments(client, filter);
    return pagedPayload(await findShipments(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleGetShipment = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getShipmentForStaff(client, id));
  successResponse(res, { payload });
};

// FR-29a, FR-29b, FR-29e, FR-30a.
export const handleUpdateShipmentStatus = async (req, res) => {
  const data = matchedData(req);
  const { shipment, wasMasked } = await withTx((client) =>
    updateShipmentStatus(client, actorOf(req), data.id, {
      status: data.status,
      reason: data.reason ?? null,
      notes: data.notes ?? null,
      rescheduledTo: data.rescheduled_to ?? null,
    }),
  );
  successResponse(res, {
    status: 201,
    message: withMaskNote('Shipment status recorded', wasMasked),
    payload: { shipment, reason_masked: wasMasked },
  });
};

// FR-22c, FR-22e, FR-29a: an administrator decides a shipment in exception.
export const handleResolveShipmentException = async (req, res) => {
  const data = matchedData(req);
  const isCancel = data.resolution === 'cancel';
  const { shipment, wasMasked } = await withTx((client) =>
    resolveShipmentException(client, actorOf(req), data.id, {
      resolution: data.resolution,
      reason: data.reason,
      notes: data.notes ?? null,
      rescheduledTo: isCancel ? null : data.rescheduled_to,
      refundAmount: isCancel ? data.refund_amount : null,
      affectsProductValue: data.affects_product_value ?? true,
    }),
  );
  successResponse(res, {
    message: withMaskNote(isCancel ? 'Order cancelled' : 'Shipment rescheduled', wasMasked),
    payload: { shipment, reason_masked: wasMasked },
  });
};

// Check, upload, then write: the upload happens between the two transactions.
const withOptionalFile = async (req, { field, required }, prepare, write) => {
  const limits = await withTx(prepare);
  const files = checkDocuments(req.files, [{ name: field, required }], limits);
  return withUploadedImages(files, { folder: DELIVERY_UPLOAD_FOLDER }, ([asset]) =>
    withTx((client) => write(client, asset ?? null)),
  );
};

// FR-22d, FR-22e, FR-22f.
export const handleRecordFailedAttempt = async (req, res) => {
  const data = matchedData(req);
  const attempt = {
    kind: data.kind,
    reason: data.reason,
    rescheduledTo: data.rescheduled_to ?? null,
  };
  const { wasMasked, ...result } = await withOptionalFile(
    req,
    { field: EVIDENCE_FIELD, required: false },
    (client) => prepareFailedAttempt(client, data.id, attempt),
    (client, asset) => recordFailedAttempt(client, actorOf(req), data.id, attempt, asset),
  );
  successResponse(res, {
    status: 201,
    message: withMaskNote('Failed attempt recorded', wasMasked),
    payload: { ...result, reason_masked: wasMasked },
  });
};

// FR-29d, FR-29e.
export const handleRecordReceiptProof = async (req, res) => {
  const data = matchedData(req);
  const proof = { method: data.method, code: data.code ?? null };
  const payload = await withOptionalFile(
    req,
    { field: PROOF_FIELD, required: FILE_PROOF_METHODS.includes(data.method) },
    (client) => prepareReceiptProof(client, data.id, proof),
    (client, asset) => recordReceiptProof(client, actorOf(req), data.id, proof, asset),
  );
  successResponse(res, { status: 201, message: 'Proof of receipt recorded', payload });
};

// FR-29d.
export const handleIssueReceiptCode = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => issueReceiptCode(client, req.user.id, id));
  successResponse(res, {
    status: 201,
    message: 'Show this code to receive the delivery; it replaces any earlier one',
    payload,
  });
};

// FR-26d, FR-29c.
export const handleGetOrderShipment = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getPartyShipment(client, req.user.id, id));
  successResponse(res, { payload });
};
