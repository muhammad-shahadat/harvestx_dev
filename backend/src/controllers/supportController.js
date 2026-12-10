import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { SUPPORT_ATTACHMENT_FIELD, SUPPORT_UPLOAD_FOLDER } from '../config/support.js';
import { withTx } from '../config/db.js';
import {
  SUPPORT_STAFF,
  countOwnSupportRequests,
  countSupportQueue,
  findOwnSupportRequests,
  findSupportQueue,
} from '../models/supportModel.js';
import {
  addSupportMessage,
  createSupportRequest,
  getSupportAttachmentLink,
  getSupportRequest,
  manageSupportRequest,
  prepareSupportMessage,
  prepareSupportRequest,
} from '../services/supportService.js';
import { checkDocuments, withUploadedImages } from '../services/uploadService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const ownerScope = (req) => ({ ownerId: req.user.id });
const staffScope = () => SUPPORT_STAFF;

const checkAttachments = (req, limits) => {
  const files = checkDocuments(
    req.files,
    [{ name: SUPPORT_ATTACHMENT_FIELD, required: false }],
    limits,
  );
  if (files.length > limits.maxCount) {
    const message = `Send at most ${limits.maxCount} files`;
    throw createHttpError(422, 'Validation failed', {
      code: 'VALIDATION_FAILED',
      errors: [{ field: SUPPORT_ATTACHMENT_FIELD, message }],
    });
  }
  return files;
};

const UPLOAD = { folder: SUPPORT_UPLOAD_FOLDER };

// FR-37c. Check, upload, then write: the files upload between the two transactions.
export const handleCreateSupportRequest = async (req, res) => {
  const data = matchedData(req);
  const request = {
    subject: data.subject,
    body: data.body,
    orderId: data.order_id ?? null,
    conversationId: data.conversation_id ?? null,
  };
  const limits = await withTx((client) => prepareSupportRequest(client, req.user.id, request));
  const files = checkAttachments(req, limits);
  const payload = await withUploadedImages(files, UPLOAD, (assets) =>
    withTx((client) => createSupportRequest(client, req.user.id, request, assets)),
  );
  successResponse(res, { status: 201, message: 'Support request sent', payload });
};

// FR-37d: the caller's own.
export const handleListSupportRequests = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { status: data.status ?? null };
  const payload = await withTx(async (client) => {
    const total = await countOwnSupportRequests(client, req.user.id, filter);
    const items = await findOwnSupportRequests(client, req.user.id, filter, page);
    return pagedPayload(items, total, page);
  });
  successResponse(res, { payload });
};

export const handleListSupportQueue = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { status: data.status ?? null, assignedTo: data.assigned_to ?? null };
  const payload = await withTx(async (client) => {
    const total = await countSupportQueue(client, filter);
    return pagedPayload(await findSupportQueue(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

const getHandler = (scopeOf) => async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getSupportRequest(client, scopeOf(req), id));
  successResponse(res, { payload });
};

export const handleGetSupportRequest = getHandler(ownerScope);
export const handleGetSupportRequestForStaff = getHandler(staffScope);

const attachmentHandler = (scopeOf) => async (req, res) => {
  const { id, attachment_id: attachmentId } = matchedData(req);
  const payload = await withTx((client) =>
    getSupportAttachmentLink(client, scopeOf(req), id, attachmentId),
  );
  successResponse(res, { payload });
};

export const handleGetSupportAttachment = attachmentHandler(ownerScope);
export const handleGetSupportAttachmentForStaff = attachmentHandler(staffScope);

const messageHandler = (scopeOf) => async (req, res) => {
  const data = matchedData(req);
  const scope = scopeOf(req);
  const limits = await withTx((client) => prepareSupportMessage(client, scope, data.id));
  const files = checkAttachments(req, limits);
  const payload = await withUploadedImages(files, UPLOAD, (assets) =>
    withTx((client) =>
      addSupportMessage(client, req.user.id, scope, data.id, { body: data.body }, assets),
    ),
  );
  successResponse(res, { status: 201, message: 'Message added', payload });
};

export const handleCreateSupportMessage = messageHandler(ownerScope);
export const handleCreateSupportMessageForStaff = messageHandler(staffScope);

// FR-37d, FR-36h.
export const handleUpdateSupportRequest = async (req, res) => {
  const data = matchedData(req);
  const actor = { actorId: req.user.id, ip: req.ip ?? null };
  const payload = await withTx((client) =>
    manageSupportRequest(client, actor, data.id, {
      status: data.status,
      assignedTo: data.assigned_to,
    }),
  );
  successResponse(res, { message: 'Support request updated', payload });
};
