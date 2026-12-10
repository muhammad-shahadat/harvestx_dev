import { body, query } from 'express-validator';
import {
  CANCELLATION_REQUEST_STATUSES,
  DIRECT_REFUND_CATEGORIES,
  REFUND_CATEGORIES,
  REFUND_REASON_MAX,
  REFUND_STATUSES,
} from '../config/refunds.js';
import { MONEY_MAX } from '../utils/decimalText.js';
import { decimalText, pagination, paramUuid, requiredText } from './commonFields.js';

const oneOf = (chain, field, values) =>
  chain.isIn(values).withMessage(`${field} must be one of: ${values.join(', ')}`);

// FR-25e: whether the refund lowers what the farmer is owed. Strictly true or false.
const productValueFlag = (chain) =>
  chain
    .isBoolean({ strict: true })
    .withMessage('affects_product_value must be true or false')
    .bail()
    .toBoolean(true);

// Decision 14: the administrator enters the amount; it is money text, never a float.
const refundAmount = (field, label, min) =>
  decimalText(body(field), label, { scale: 2, min, max: MONEY_MAX });

const reason = (field = 'reason') => requiredText(body(field), 'Reason', REFUND_REASON_MAX);

// --- Cancellation requests (FR-22b, FR-22c) -------------------------------------------------------

// FR-22b: the party always says why.
export const createCancellationRequestValidator = [paramUuid(), reason()];

export const listCancellationRequestsValidator = [
  oneOf(query('status').optional(), 'status', CANCELLATION_REQUEST_STATUSES),
  ...pagination,
];

// Decision 14. "0" or "0.00" cancels without a refund. The cap is checked against the payment.
export const approveCancellationRequestValidator = [
  paramUuid(),
  refundAmount('refund_amount', 'Refund amount', '0'),
  productValueFlag(body('affects_product_value').optional()),
  reason('note'),
];

export const rejectCancellationRequestValidator = [paramUuid(), reason('note')];

// --- Refunds (FR-25) ------------------------------------------------------------------------------

export const listRefundsValidator = [
  oneOf(query('status').optional(), 'status', REFUND_STATUSES),
  oneOf(query('category').optional(), 'category', REFUND_CATEGORIES),
  query('order_id').optional().isUUID().withMessage('order_id has the wrong format'),
  ...pagination,
];

// FR-25a, FR-25b. The amount is what the administrator decided (decision 14); the server checks it
// against the payment's cap (FR-25c).
export const createRefundValidator = [
  body('payment_id').isUUID().withMessage('Payment is required as an id'),
  refundAmount('amount', 'Amount', '0.01'),
  reason(),
  oneOf(body('category'), 'category', DIRECT_REFUND_CATEGORIES),
  productValueFlag(body('affects_product_value')),
];

export const approveRefundValidator = [paramUuid(), reason().optional()];

export const refundIdValidator = [paramUuid()];

export const orderRefundsValidator = [paramUuid(), ...pagination];
