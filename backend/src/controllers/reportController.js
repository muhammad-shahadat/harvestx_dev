import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { countReportsByReporter, findReportsByReporter } from '../models/reportModel.js';
import { createReport } from '../services/reportService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

export const handleCreateReport = async (req, res) => {
  const { target_type: targetType, target_id: targetId, reason, note = null } = matchedData(req);
  const report = await withTx((client) =>
    createReport(client, req.user, { targetType, targetId, reason, note }),
  );
  successResponse(res, { status: 201, message: 'Report received', payload: report });
};

// FR-15b: the reporter follows the status and outcome here.
export const handleListMyReports = async (req, res) => {
  const page = toPage(matchedData(req));
  const payload = await withTx(async (client) => {
    const total = await countReportsByReporter(client, req.user.id);
    return pagedPayload(await findReportsByReporter(client, req.user.id, page), total, page);
  });
  successResponse(res, { payload });
};
