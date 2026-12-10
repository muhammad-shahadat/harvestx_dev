import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { EXPORT_MAX_ROWS } from '../config/reportExports.js';
import { findReportRows } from '../models/reportExportModel.js';
import { toCsv } from '../utils/csv.js';
import { successResponse } from '../utils/response.js';

// FR-38d. `name` is fixed by the route, never taken from the request.
export const exportHandler = (name) => async (req, res) => {
  const { from, to, format = 'json' } = matchedData(req);
  const { columns, rows } = await withTx((client) =>
    findReportRows(client, name, { from, to }, EXPORT_MAX_ROWS + 1),
  );
  // A report that stopped part way would read as complete.
  if (rows.length > EXPORT_MAX_ROWS) {
    throw createHttpError(422, 'The report is too large; choose a shorter period', {
      code: 'REPORT_TOO_LARGE',
    });
  }
  if (format === 'csv') {
    res
      .attachment(`${name}_${from}_${to}.csv`)
      .type('text/csv; charset=utf-8')
      .send(toCsv(columns, rows));
    return;
  }
  successResponse(res, { payload: { from, to, items: rows } });
};
