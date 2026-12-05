import { body, param, query } from 'express-validator';
import {
  BUYER_POLICY_KINDS,
  LATE_RESOLUTIONS,
  LIST_REASON_MAX,
  PAYMENT_CURRENCY,
} from '../config/payments.js';
import { FAKE_OUTCOMES } from '../services/fakePaymentGateway.js';
import { MONEY_MAX } from '../utils/decimalText.js';
import { decimalText, pagination, paramUuid, requiredText } from './commonFields.js';

const MAX_INT = 2_147_483_647;

const positiveInt = (chain, message) =>
  chain.isInt({ min: 1, max: MAX_INT }).withMessage(message).bail().toInt();

// FR-23d, FR-19c. Only the terms the buyer saw: the snapshot version from GET /checkout and the
// policy versions they read. No amount is read; anything else in the body is dropped.
export const createPaymentValidator = [
  paramUuid(),
  positiveInt(body('snapshot_version'), 'The snapshot version you saw at checkout is required'),
  ...BUYER_POLICY_KINDS.map((kind) =>
    positiveInt(
      body(`policy_versions.${kind}`),
      `The ${kind} policy version you read is required`,
    ),
  ),
];

export const orderPaymentsValidator = [paramUuid(), ...pagination];

export const paymentIdValidator = [paramUuid()];

const webhookText = (field) =>
  body(field)
    .optional()
    .isString()
    .withMessage(`${field} must be text`)
    .bail()
    .isLength({ max: 100 })
    .withMessage(`${field} must be at most 100 characters`);

// The provider's name, as the gateway calls itself (paymentGatewayService.js), and the fields of
// its callback that the controller passes on. The gateway's own parser decides what is required;
// a provider with other field names adds them here.
export const webhookValidator = [
  param('provider')
    .matches(/^[a-z][a-z0-9_]{0,29}$/)
    .withMessage('Unknown payment provider'),
  webhookText('event_id'),
  webhookText('merchant_ref'),
];

export const latePaymentsValidator = [
  query('late_resolution')
    .optional()
    .isIn(LATE_RESOLUTIONS)
    .withMessage(`late_resolution must be one of: ${LATE_RESOLUTIONS.join(', ')}`),
  ...pagination,
];

// FR-36h: staff always say why.
export const reinstatePaymentValidator = [
  paramUuid(),
  requiredText(body('reason'), 'Reason', LIST_REASON_MAX),
];

export const invoiceIdValidator = [paramUuid()];

// The fake gateway's stand-in for the provider's checkout page (development and tests only).
export const fakeCompleteValidator = [
  param('merchant_ref')
    .matches(/^[A-Za-z0-9_-]{1,100}$/)
    .withMessage('Payment reference has the wrong format'),
  body('outcome')
    .isIn(FAKE_OUTCOMES)
    .withMessage(`outcome must be one of: ${FAKE_OUTCOMES.join(', ')}`),
  // A provider that charged another amount or currency, to try the mismatch check (FR-24a).
  decimalText(body('amount').optional(), 'Amount', { scale: 2, min: '0.01', max: MONEY_MAX }),
  body('currency')
    .optional()
    .matches(/^[A-Z]{3}$/)
    .withMessage(`Currency must be three capital letters such as ${PAYMENT_CURRENCY}`),
];
