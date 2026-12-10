import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import {
  countApplications,
  findApplicationDetail,
  findApplicationDocument,
  findApplicationDocuments,
  findApplications,
} from '../models/applicationModel.js';
import { decideApplication } from '../services/applicationService.js';
import { createSignedImageUrl } from '../services/uploadService.js';
import { formatOfMimeType } from '../utils/imageType.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

export const handleListApplications = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { status: data.status ?? null, kind: data.kind ?? null };
  const payload = await withTx(async (client) => {
    const total = await countApplications(client, filter);
    return pagedPayload(await findApplications(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleGetApplication = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx(async (client) => {
    const application = await findApplicationDetail(client, id);
    if (!application) {
      throw createHttpError(404, 'Application not found', { code: 'APPLICATION_NOT_FOUND' });
    }
    return { ...application, documents: await findApplicationDocuments(client, id) };
  });
  successResponse(res, { payload });
};

// FR-3e, FR-4e, FR-40d
export const handleGetApplicationDocument = async (req, res) => {
  const { id, attachment_id: attachmentId } = matchedData(req);
  const document = await withTx((client) => findApplicationDocument(client, id, attachmentId));
  if (!document) {
    throw createHttpError(404, 'Document not found', { code: 'DOCUMENT_NOT_FOUND' });
  }
  const payload = createSignedImageUrl(document.storage_key, formatOfMimeType(document.mime_type));
  successResponse(res, { payload });
};

const handleDecision = (decision, message) => async (req, res) => {
  const { id, reason } = matchedData(req);
  const payload = await withTx((client) =>
    decideApplication(client, {
      decision,
      actorId: req.user.id,
      applicationId: id,
      reason,
      ip: req.ip ?? null,
    }),
  );
  successResponse(res, { message, payload });
};

export const handleApproveApplication = handleDecision('approve', 'Application approved');
export const handleRejectApplication = handleDecision('reject', 'Application rejected');
export const handleRequestCorrection = handleDecision('request_correction', 'Correction requested');
