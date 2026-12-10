import { query } from 'express-validator';
import { EXPORT_FORMATS, EXPORT_MAX_DAYS } from '../config/reportExports.js';
import { calendarDate } from './commonFields.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// Both days are included, so one day is from = to. Calendar days only; SQL reads them in Dhaka.
// NaN when `from` is itself wrong: it then reports its own error, and both checks below pass.
const daysCovered = (from, to) => (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;

export const exportValidator = [
  calendarDate(query('from'), 'from'),
  calendarDate(query('to'), 'to')
    .bail()
    .custom((to, { req }) => !(daysCovered(req.query.from, to) <= 0))
    .withMessage('to must not be before from')
    .bail()
    .custom((to, { req }) => !(daysCovered(req.query.from, to) > EXPORT_MAX_DAYS))
    .withMessage(`The period may be at most ${EXPORT_MAX_DAYS} days`),
  query('format')
    .optional()
    .isString()
    .bail()
    .isIn(EXPORT_FORMATS)
    .withMessage(`format must be one of: ${EXPORT_FORMATS.join(', ')}`),
];
