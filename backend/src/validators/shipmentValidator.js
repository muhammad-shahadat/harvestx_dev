import { body, query } from 'express-validator';
import {
  ATTEMPT_KINDS,
  CONFIRMATION_CODE_DIGITS,
  EXCEPTION_RESOLUTIONS,
  PROOF_METHODS,
  SHIPMENT_NOTES_MAX,
  SHIPMENT_REASON_MAX,
  SHIPMENT_STATUSES,
  STATUSES_NEEDING_REASON,
  STATUS_UPDATE_TARGETS,
} from '../config/delivery.js';
import { ORDER_STATUSES } from '../config/orders.js';
import { MONEY_MAX } from '../utils/decimalText.js';
import {
  clearableLongText,
  decimalText,
  endsInFuture,
  isoInstant,
  longText,
  pagination,
  paramUuid,
} from './commonFields.js';

const oneOf = (chain, label, values) =>
  chain
    .isString()
    .bail()
    .isIn(values)
    .withMessage(`${label} must be one of: ${values.join(', ')}`);

export const listShipmentsValidator = [
  oneOf(query('status').optional(), 'status', SHIPMENT_STATUSES),
  oneOf(query('order_status').optional(), 'order_status', ORDER_STATUSES),
  query('run_id').optional().isUUID().withMessage('run_id has the wrong format'),
  ...pagination,
];

export const shipmentIdValidator = [paramUuid()];

// FR-22d, FR-22e: the new date and time. The service says when it may be left out.
const rescheduledTo = () =>
  isoInstant(body('rescheduled_to').optional({ values: 'null' }), 'Rescheduled time')
    .bail()
    .custom(endsInFuture)
    .withMessage('The rescheduled time must be in the future');

// FR-29a, FR-29b.
export const statusUpdateValidator = [
  paramUuid(),
  oneOf(body('status'), 'status', STATUS_UPDATE_TARGETS),
  clearableLongText('reason', 'Reason', SHIPMENT_REASON_MAX),
  body('reason')
    .custom(
      (value, { req }) =>
        !STATUSES_NEEDING_REASON.includes(req.body?.status) ||
        (typeof value === 'string' && value !== ''),
    )
    .withMessage('Say why: this status needs a reason'),
  clearableLongText('notes', 'Notes', SHIPMENT_NOTES_MAX),
  rescheduledTo(),
];

// FR-22d, FR-22e. Multipart when there is evidence.
export const failedAttemptValidator = [
  paramUuid(),
  oneOf(body('kind'), 'kind', ATTEMPT_KINDS),
  longText(body('reason'), 'Reason', SHIPMENT_REASON_MAX),
  rescheduledTo(),
];

// FR-22c, FR-22e, FR-29a. Rescheduling needs the new time; cancelling needs the refund the
// administrator decided (decision 14), "0" for none.
const resolving = (resolution) => (value, { req }) => req.body?.resolution === resolution;

export const resolveExceptionValidator = [
  paramUuid(),
  oneOf(body('resolution'), 'resolution', EXCEPTION_RESOLUTIONS),
  longText(body('reason'), 'Reason', SHIPMENT_REASON_MAX),
  clearableLongText('notes', 'Notes', SHIPMENT_NOTES_MAX),
  isoInstant(body('rescheduled_to').if(resolving('reschedule')), 'Rescheduled time')
    .bail()
    .custom(endsInFuture)
    .withMessage('The rescheduled time must be in the future'),
  decimalText(body('refund_amount').if(resolving('cancel')), 'Refund amount', {
    scale: 2,
    min: '0',
    max: MONEY_MAX,
  }),
  body('affects_product_value')
    .if(resolving('cancel'))
    .optional()
    .isBoolean({ strict: true })
    .withMessage('affects_product_value must be true or false')
    .bail()
    .toBoolean(true),
];

// FR-29d. Multipart when there is a file.
export const receiptProofValidator = [
  paramUuid(),
  oneOf(body('method'), 'method', PROOF_METHODS),
  body('code')
    .if((value, { req }) => req.body?.method === 'confirmation_code')
    .isString()
    .withMessage('Enter the code from the buyer account')
    .bail()
    .trim()
    .matches(new RegExp(`^\\d{${CONFIRMATION_CODE_DIGITS}}$`))
    .withMessage(`The code has ${CONFIRMATION_CODE_DIGITS} digits`),
];
