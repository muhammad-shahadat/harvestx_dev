import { body, query } from 'express-validator';
import {
  ATTEMPT_KINDS,
  CONFIRMATION_CODE_DIGITS,
  PROOF_METHODS,
  SHIPMENT_NOTES_MAX,
  SHIPMENT_REASON_MAX,
  SHIPMENT_STATUSES,
  STATUSES_NEEDING_REASON,
  STATUS_UPDATE_TARGETS,
} from '../config/delivery.js';
import { ORDER_STATUSES } from '../config/orders.js';
import {
  clearableLongText,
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
