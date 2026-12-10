import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { COMPLAINT_EVIDENCE_FIELD, COMPLAINT_UPLOAD_FOLDER } from '../config/complaints.js';
import { withTx } from '../config/db.js';
import {
  countPartyComplaints,
  countStaffComplaints,
  findPartyComplaints,
  findStaffComplaints,
} from '../models/complaintModel.js';
import { STAFF_SCOPE } from '../models/orderModel.js';
import { acceptDelivery } from '../services/acceptanceService.js';
import {
  addResponse,
  getComplaint,
  getEvidenceLink,
  prepareComplaint,
  prepareResponse,
  raiseComplaint,
  resolveComplaint,
} from '../services/complaintService.js';
import { checkDocuments, withUploadedImages } from '../services/uploadService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const partyScope = (req) => ({ partyId: req.user.id });
const staffScope = () => STAFF_SCOPE;

const checkEvidence = (req, limits) => {
  const files = checkDocuments(
    req.files,
    [{ name: COMPLAINT_EVIDENCE_FIELD, required: false }],
    limits,
  );
  if (files.length > limits.maxCount) {
    const message = `Send at most ${limits.maxCount} photos`;
    throw createHttpError(422, message, {
      code: 'VALIDATION_FAILED',
      errors: [{ field: COMPLAINT_EVIDENCE_FIELD, message }],
    });
  }
  return files;
};

const UPLOAD = { folder: COMPLAINT_UPLOAD_FOLDER };

// FR-30b.
export const handleAcceptDelivery = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => acceptDelivery(client, req.user.id, id));
  successResponse(res, { message: 'Delivery accepted', payload });
};

// FR-30c. Check, upload, then write: the photos upload between the two transactions.
export const handleCreateComplaint = async (req, res) => {
  const data = matchedData(req);
  const limits = await withTx((client) => prepareComplaint(client, req.user.id, data.id));
  const files = checkEvidence(req, limits);
  const complaint = {
    type: data.type,
    description: data.description,
    affectedQuantity: data.affected_quantity,
  };
  const payload = await withUploadedImages(files, UPLOAD, (assets) =>
    withTx((client) => raiseComplaint(client, req.user.id, data.id, complaint, assets)),
  );
  successResponse(res, { status: 201, message: 'Complaint raised', payload });
};

// FR-30f: the caller's own orders, as buyer or farmer.
export const handleListComplaints = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { status: data.status ?? null };
  const payload = await withTx(async (client) => {
    const total = await countPartyComplaints(client, req.user.id, filter);
    const items = await findPartyComplaints(client, req.user.id, filter, page);
    return pagedPayload(items, total, page);
  });
  successResponse(res, { payload });
};

// FR-30f, FR-35c.
export const handleListComplaintsForStaff = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { status: data.status ?? null, orderId: data.order_id ?? null };
  const payload = await withTx(async (client) => {
    const total = await countStaffComplaints(client, filter);
    return pagedPayload(await findStaffComplaints(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

const getHandler = (scopeOf) => async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getComplaint(client, scopeOf(req), id));
  successResponse(res, { payload });
};

export const handleGetComplaint = getHandler(partyScope);
export const handleGetComplaintForStaff = getHandler(staffScope);

const evidenceHandler = (scopeOf) => async (req, res) => {
  const { id, attachment_id: attachmentId } = matchedData(req);
  const payload = await withTx((client) =>
    getEvidenceLink(client, scopeOf(req), id, attachmentId),
  );
  successResponse(res, { payload });
};

export const handleGetEvidence = evidenceHandler(partyScope);
export const handleGetEvidenceForStaff = evidenceHandler(staffScope);

// FR-30e.
const responseHandler = (scopeOf) => async (req, res) => {
  const data = matchedData(req);
  const scope = scopeOf(req);
  const limits = await withTx((client) => prepareResponse(client, scope, data.id));
  const files = checkEvidence(req, limits);
  const payload = await withUploadedImages(files, UPLOAD, (assets) =>
    withTx((client) =>
      addResponse(client, req.user.id, scope, data.id, { body: data.body }, assets),
    ),
  );
  successResponse(res, { status: 201, message: 'Response added', payload });
};

export const handleCreateResponse = responseHandler(partyScope);
export const handleCreateResponseForStaff = responseHandler(staffScope);

// FR-30f, FR-36h.
export const handleResolveComplaint = async (req, res) => {
  const data = matchedData(req);
  const actor = { actorId: req.user.id, ip: req.ip ?? null };
  const payload = await withTx((client) =>
    resolveComplaint(client, actor, data.id, {
      outcome: data.outcome,
      reason: data.reason,
      amount: data.amount,
      affectsProductValue: data.affects_product_value,
    }),
  );
  successResponse(res, { message: 'Complaint resolved', payload });
};
