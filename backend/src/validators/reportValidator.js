import { body, query } from 'express-validator';
import { REPORT_TARGET_TYPES, TRANSCRIPT_LINKS } from '../config/reports.js';
import {
  BIGINT_ID,
  bigintCursor,
  clearableLongText,
  exactlyOneOf,
  isoInstant,
  longText,
  pagination,
  paramUuid,
} from './commonFields.js';

// The schema's CHECK on reports.reason.
const REPORT_REASONS = ['misleading', 'abusive', 'suspicious', 'spam', 'other'];
const REPORT_STATUSES = ['open', 'under_review', 'action_taken', 'dismissed'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const createReportValidator = [
  body('target_type')
    .isIn(REPORT_TARGET_TYPES)
    .withMessage(`Target type must be one of: ${REPORT_TARGET_TYPES.join(', ')}`),
  // Messages have bigint ids; every other target has a uuid.
  body('target_id')
    .isString()
    .withMessage('Target id is required')
    .bail()
    .custom((value, { req }) =>
      req.body.target_type === 'message' ? BIGINT_ID.test(value) : UUID.test(value),
    )
    .withMessage('Target id has the wrong format'),
  body('reason')
    .isIn(REPORT_REASONS)
    .withMessage(`Reason must be one of: ${REPORT_REASONS.join(', ')}`),
  clearableLongText('note', 'Note', 1000),
];

export const listMyReportsValidator = [...pagination];

export const listReportsValidator = [
  ...pagination,
  query('status')
    .optional()
    .isIn(REPORT_STATUSES)
    .withMessage(`Status must be one of: ${REPORT_STATUSES.join(', ')}`),
  query('target_type')
    .optional()
    .isIn(REPORT_TARGET_TYPES)
    .withMessage(`Target type must be one of: ${REPORT_TARGET_TYPES.join(', ')}`),
];

export const reportIdValidator = [paramUuid()];

export const resolveReportValidator = [
  paramUuid(),
  body('status')
    .isIn(['action_taken', 'dismissed'])
    .withMessage('Status must be action_taken or dismissed'),
  // The reporter sees this text (FR-15b).
  longText(body('outcome'), 'Outcome', 1000),
];

export const listMaskingEventsValidator = [
  ...pagination,
  isoInstant(query('since').optional(), 'Since'),
  query('user_id').optional().isUUID().withMessage('User id has the wrong format'),
];

export const transcriptAccessValidator = [
  paramUuid(),
  longText(body('reason'), 'Reason', 500)
    .bail()
    .isLength({ min: 10 })
    .withMessage('Give a reason of at least 10 characters'),
  ...TRANSCRIPT_LINKS.map((field) =>
    body(field).optional({ values: 'null' }).isUUID().withMessage('Id has the wrong format'),
  ),
  exactlyOneOf(TRANSCRIPT_LINKS),
  bigintCursor(body('cursor')),
  body('limit')
    .optional()
    .isInt({ min: 1, max: 500 })
    .withMessage('Limit must be 1 to 500')
    .bail()
    .toInt(),
];
