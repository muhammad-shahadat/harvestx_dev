import { body, param, query } from 'express-validator';
import { SUPPORT_BODY_MAX, SUPPORT_STATUSES, SUPPORT_SUBJECT_MAX } from '../config/support.js';
import { atLeastOneOf, longText, pagination, paramUuid, requiredText } from './commonFields.js';

const uuid = (chain, label) =>
  chain.isString().bail().isUUID().withMessage(`${label} has the wrong format`);

const status = (chain) =>
  chain
    .isString()
    .bail()
    .isIn(SUPPORT_STATUSES)
    .withMessage(`status must be one of: ${SUPPORT_STATUSES.join(', ')}`);

const messageBody = () => longText(body('body'), 'Message', SUPPORT_BODY_MAX);

// FR-37c. Multipart when there are attachments. is_staff is not a field anyone can send.
export const createSupportRequestValidator = [
  requiredText(body('subject'), 'Subject', SUPPORT_SUBJECT_MAX),
  messageBody(),
  uuid(body('order_id').optional(), 'order_id'),
  uuid(body('conversation_id').optional(), 'conversation_id'),
];

export const supportRequestIdValidator = [paramUuid()];

export const supportAttachmentValidator = [
  paramUuid(),
  param('attachment_id').isUUID().withMessage('attachment_id has the wrong format'),
];

export const supportMessageValidator = [paramUuid(), messageBody()];

export const listSupportRequestsValidator = [status(query('status').optional()), ...pagination];

export const listSupportQueueValidator = [
  status(query('status').optional()),
  uuid(query('assigned_to').optional(), 'assigned_to'),
  ...pagination,
];

// FR-37d. assigned_to: null takes the request off whoever has it.
export const updateSupportRequestValidator = [
  atLeastOneOf(['status', 'assigned_to']),
  paramUuid(),
  status(body('status').optional()),
  body('assigned_to')
    .optional()
    .custom((value) => value === null || typeof value === 'string')
    .withMessage('assigned_to has the wrong format')
    .bail()
    .if((value) => value !== null)
    .isUUID()
    .withMessage('assigned_to has the wrong format'),
];
