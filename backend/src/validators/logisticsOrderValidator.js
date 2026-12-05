import { body, query } from 'express-validator';
import { LOGISTICS_STAGES } from '../config/orders.js';
import { MONEY_MAX } from '../utils/decimalText.js';
import {
  compareInstant,
  decimalText,
  endsInFuture,
  isoInstant,
  laterThan,
  pagination,
  paramUuid,
} from './commonFields.js';

// GET /logistics/orders. Left out, the stage is awaiting_plan.
export const listLogisticsOrdersValidator = [
  query('stage')
    .optional()
    .isIn(LOGISTICS_STAGES)
    .withMessage(`stage must be one of: ${LOGISTICS_STAGES.join(', ')}`),
  ...pagination,
];

// FR-26c, FR-26d. The charge is the only amount staff send; the total is computed (FR-23a). The
// crop is collected before it is delivered, and a plan whose pickup is already over is useless.
export const deliveryPlanValidator = [
  paramUuid(),
  decimalText(body('delivery_charge'), 'Delivery charge', {
    scale: 2,
    min: '0',
    max: MONEY_MAX,
  }),
  isoInstant(body('pickup_window_start'), 'Pickup window start'),
  isoInstant(body('pickup_window_end'), 'Pickup window end')
    .bail()
    .custom(laterThan('pickup_window_start'))
    .withMessage('The pickup window must end after it starts')
    .bail()
    .custom(endsInFuture)
    .withMessage('The pickup window must end in the future'),
  isoInstant(body('delivery_window_start'), 'Delivery window start')
    .bail()
    .custom(compareInstant('pickup_window_start', (start, pickupStart) => start >= pickupStart))
    .withMessage('Delivery cannot start before the pickup window starts'),
  isoInstant(body('delivery_window_end'), 'Delivery window end')
    .bail()
    .custom(laterThan('delivery_window_start'))
    .withMessage('The delivery window must end after it starts')
    .bail()
    .custom(compareInstant('pickup_window_end', (end, pickupEnd) => end >= pickupEnd))
    .withMessage('Delivery cannot end before the pickup window ends'),
];

// FR-1f.
export const orderContactsValidator = [paramUuid()];
