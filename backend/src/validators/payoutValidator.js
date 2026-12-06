import { body, query } from 'express-validator';
import {
  ACCOUNT_NAME_MAX,
  ACCOUNT_NUMBER_PATTERN,
  BRANCH_MAX,
  PAYOUT_METHOD_KINDS,
  PAYOUT_METHOD_STATUSES,
  PAYOUT_REASON_MAX,
  PAYOUT_REFERENCE_MAX,
  PAYOUT_STATUSES,
  PROVIDER_MAX,
  ROUTING_NUMBER_PATTERN,
  SETTLEMENT_VIEWS,
} from '../config/payouts.js';
import { MONEY_MAX } from '../utils/decimalText.js';
import {
  calendarDate,
  clearableText,
  decimalText,
  pagination,
  paramUuid,
  requiredText,
} from './commonFields.js';

const oneOf = (chain, field, values) =>
  chain.isIn(values).withMessage(`${field} must be one of: ${values.join(', ')}`);

const reason = (chain = body('reason')) => requiredText(chain, 'Reason', PAYOUT_REASON_MAX);

const queryUuid = (field) =>
  query(field).optional().isUUID().withMessage(`${field} has the wrong format`);

// --- Payout methods (FR-31a to FR-31c) ------------------------------------------------------------

export const submitPayoutMethodValidator = [
  oneOf(body('kind'), 'kind', PAYOUT_METHOD_KINDS),
  requiredText(body('provider'), 'Provider', PROVIDER_MAX),
  requiredText(body('account_name'), 'Account name', ACCOUNT_NAME_MAX),
  // Spaces and hyphens are how people write numbers; only the digits are kept.
  body('account_number')
    .isString()
    .withMessage('Account number is required as text')
    .bail()
    .customSanitizer((value) => value.replace(/[\s-]/g, ''))
    .matches(ACCOUNT_NUMBER_PATTERN)
    .withMessage('Account number must be 8 to 20 digits'),
  clearableText('branch', 'Branch', BRANCH_MAX),
  body('routing_number')
    .custom((value, { req }) =>
      req.body?.kind === 'bank'
        ? typeof value === 'string' && ROUTING_NUMBER_PATTERN.test(value)
        : value === undefined || value === null,
    )
    .withMessage('Routing number is 9 digits, and is sent for bank accounts only'),
];

export const listPayoutMethodsValidator = [
  oneOf(query('status').optional(), 'status', PAYOUT_METHOD_STATUSES),
  ...pagination,
];

export const verifyPayoutMethodValidator = [paramUuid(), reason(body('reason').optional())];

// For rejecting a method, revealing its number, and failing or reversing a payout.
export const idWithReasonValidator = [paramUuid(), reason()];

// --- Settlements and payouts (FR-31, FR-32) -------------------------------------------------------

export const listSettlementsValidator = [
  oneOf(query('status').optional(), 'status', SETTLEMENT_VIEWS),
  ...pagination,
];

export const ownPayoutsValidator = [...pagination];

export const listPayoutsValidator = [
  oneOf(query('status').optional(), 'status', PAYOUT_STATUSES),
  queryUuid('order_id'),
  queryUuid('farmer_id'),
  ...pagination,
];

// FR-32a, FR-32c: the amount is money text the server checks against the cap. A retry names the
// attempt it replaces and says why; neither is sent otherwise.
export const createPayoutValidator = [
  body('settlement_id').isUUID().withMessage('Settlement is required as an id'),
  decimalText(body('amount'), 'Amount', { scale: 2, min: '0.01', max: MONEY_MAX }),
  body('retry_of_id').optional().isUUID().withMessage('retry_of_id has the wrong format'),
  reason(body('reason').if(body('retry_of_id').exists())),
  body('reason')
    .if(body('retry_of_id').not().exists())
    .not()
    .exists()
    .withMessage('A reason is sent only with retry_of_id'),
];

export const payoutIdValidator = [paramUuid()];

export const markPayoutPaidValidator = [
  paramUuid(),
  requiredText(body('reference'), 'Reference', PAYOUT_REFERENCE_MAX),
  calendarDate(body('paid_on'), 'Payment date'),
];
