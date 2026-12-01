import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { TRANSCRIPT_LINKS } from '../config/reports.js';
import { countMaskedUsers, findMaskingCountsByUser } from '../models/maskingEventModel.js';
import { countReportsForStaff, findReportsForStaff } from '../models/reportModel.js';
import {
  getReportForStaff,
  readTranscript,
  resolveReport,
  startReportReview,
} from '../services/reportService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const DEFAULT_TRANSCRIPT_LIMIT = 100;

const actorOf = (req) => ({ actorId: req.user.id, ip: req.ip ?? null });

// FR-36c: the oldest open report first.
export const handleListReports = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { status: data.status ?? null, targetType: data.target_type ?? null };
  const payload = await withTx(async (client) => {
    const total = await countReportsForStaff(client, filter);
    return pagedPayload(await findReportsForStaff(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleGetReport = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getReportForStaff(client, id));
  successResponse(res, { payload });
};

export const handleStartReportReview = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => startReportReview(client, actorOf(req), id));
  successResponse(res, { message: 'Review started', payload });
};

export const handleResolveReport = async (req, res) => {
  const { id, status, outcome } = matchedData(req);
  const payload = await withTx((client) =>
    resolveReport(client, actorOf(req), id, { status, outcome }),
  );
  successResponse(res, { message: 'Report resolved', payload });
};

// FR-14e.
export const handleListMaskingEvents = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { since: data.since ?? null, userId: data.user_id ?? null };
  const payload = await withTx(async (client) => {
    const total = await countMaskedUsers(client, filter);
    return pagedPayload(await findMaskingCountsByUser(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

// FR-13f. A POST because every read writes an audit entry.
export const handleReadTranscript = async (req, res) => {
  const data = matchedData(req);
  const linkField = TRANSCRIPT_LINKS.find((field) => data[field]);
  const payload = await withTx((client) =>
    readTranscript(client, actorOf(req), data.id, {
      reason: data.reason,
      linkField,
      linkId: data[linkField],
      cursor: data.cursor ?? null,
      limit: data.limit ?? DEFAULT_TRANSCRIPT_LIMIT,
    }),
  );
  successResponse(res, { message: 'Access recorded', payload });
};
