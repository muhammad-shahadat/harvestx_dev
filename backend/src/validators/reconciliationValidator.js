import { body, query } from 'express-validator';
import {
  DISCREPANCY_MAX,
  ITEM_STATUSES,
  PROVIDER_REF_MAX,
  RECORD_TYPES,
  RESOLUTION_NOTE_MAX,
} from '../config/reconciliation.js';
import { MONEY_MAX } from '../utils/decimalText.js';
import { decimalText, longText, pagination, paramUuid, requiredText } from './commonFields.js';

const oneOf = (chain, label, values) =>
  chain
    .isString()
    .bail()
    .isIn(values)
    .withMessage(`${label} must be one of: ${values.join(', ')}`);

const uuid = (chain, label) =>
  chain.isString().bail().isUUID().withMessage(`${label} has the wrong format`);

export const listReconciliationValidator = [
  oneOf(query('status').optional(), 'status', ITEM_STATUSES),
  oneOf(query('record_type').optional(), 'record_type', RECORD_TYPES),
  uuid(query('record_id').optional(), 'record_id'),
  ...pagination,
];

// FR-38c. system_amount is not accepted: it is read from our own record.
export const createReconciliationValidator = [
  oneOf(body('record_type'), 'record_type', RECORD_TYPES),
  uuid(body('record_id'), 'record_id'),
  requiredText(body('provider_ref').optional(), 'Provider reference', PROVIDER_REF_MAX),
  decimalText(body('provider_amount').optional(), 'Provider amount', {
    scale: 2,
    min: '0',
    max: MONEY_MAX,
  }),
  longText(body('discrepancy'), 'Discrepancy', DISCREPANCY_MAX),
];

export const resolveReconciliationValidator = [
  paramUuid(),
  longText(body('resolution_note'), 'Resolution note', RESOLUTION_NOTE_MAX),
];
