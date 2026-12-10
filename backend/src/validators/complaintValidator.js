import { body, param, query } from 'express-validator';
import {
  COMPLAINT_OUTCOMES,
  COMPLAINT_REASON_MAX,
  COMPLAINT_STATUSES,
  COMPLAINT_TEXT_MAX,
  COMPLAINT_TYPES,
} from '../config/complaints.js';
import { QUANTITY_MAX } from '../config/orders.js';
import { MONEY_MAX } from '../utils/decimalText.js';
import { decimalText, longText, pagination, paramUuid } from './commonFields.js';

const oneOf = (chain, label, values) =>
  chain
    .isString()
    .bail()
    .isIn(values)
    .withMessage(`${label} must be one of: ${values.join(', ')}`);

// FR-30c. Multipart when there are photos.
export const createComplaintValidator = [
  paramUuid(),
  oneOf(body('type'), 'type', COMPLAINT_TYPES),
  longText(body('description'), 'Description', COMPLAINT_TEXT_MAX),
  decimalText(body('affected_quantity'), 'Affected quantity', {
    scale: 3,
    min: '0.001',
    max: QUANTITY_MAX,
  }),
];

export const complaintIdValidator = [paramUuid()];

export const evidenceValidator = [
  paramUuid(),
  param('attachment_id').isUUID().withMessage('attachment_id has the wrong format'),
];

// FR-30e.
export const complaintResponseValidator = [
  paramUuid(),
  longText(body('body'), 'Response', COMPLAINT_TEXT_MAX),
];

const status = () => oneOf(query('status').optional(), 'status', COMPLAINT_STATUSES);

export const listComplaintsValidator = [status(), ...pagination];

export const listStaffComplaintsValidator = [
  status(),
  query('order_id').optional().isUUID().withMessage('order_id has the wrong format'),
  ...pagination,
];

// FR-30f, decision 14. Which outcomes take an amount is checked by the service.
export const resolveComplaintValidator = [
  paramUuid(),
  oneOf(body('outcome'), 'outcome', COMPLAINT_OUTCOMES),
  longText(body('reason'), 'Reason', COMPLAINT_REASON_MAX),
  decimalText(body('amount').optional(), 'Amount', { scale: 2, min: '0.01', max: MONEY_MAX }),
  body('affects_product_value')
    .optional()
    .isBoolean({ strict: true })
    .withMessage('affects_product_value must be true or false')
    .bail()
    .toBoolean(true),
];
