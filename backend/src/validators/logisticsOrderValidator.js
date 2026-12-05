import { body, query } from 'express-validator';
import { LOGISTICS_STAGES } from '../config/orders.js';
import { MONEY_MAX } from '../utils/decimalText.js';
import { ZONED_TIME, decimalText, isoInstant, pagination, paramUuid } from './commonFields.js';

// GET /logistics/orders. Left out, the stage is awaiting_plan.
export const listLogisticsOrdersValidator = [
  query('stage')
    .optional()
    .isIn(LOGISTICS_STAGES)
    .withMessage(`stage must be one of: ${LOGISTICS_STAGES.join(', ')}`),
  ...pagination,
];

// A field that failed its own checks reports itself; the comparison then passes, so one mistake
// gives one error. Date.parse alone would read zoneless text as local time and roll a day that does
// not exist, such as 30 February, into the next month.
const isRealDay = (value) => {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

const timeOf = (value) =>
  typeof value === 'string' && ZONED_TIME.test(value) && isRealDay(value)
    ? Date.parse(value)
    : Number.NaN;

const compare = (otherField, test) => (value, { req }) => {
  const other = timeOf(req.body?.[otherField]);
  return Number.isNaN(other) || test(timeOf(value), other);
};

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
    .custom(compare('pickup_window_start', (end, start) => end > start))
    .withMessage('The pickup window must end after it starts')
    .bail()
    .custom((value) => timeOf(value) > Date.now())
    .withMessage('The pickup window must end in the future'),
  isoInstant(body('delivery_window_start'), 'Delivery window start')
    .bail()
    .custom(compare('pickup_window_start', (start, pickupStart) => start >= pickupStart))
    .withMessage('Delivery cannot start before the pickup window starts'),
  isoInstant(body('delivery_window_end'), 'Delivery window end')
    .bail()
    .custom(compare('delivery_window_start', (end, start) => end > start))
    .withMessage('The delivery window must end after it starts')
    .bail()
    .custom(compare('pickup_window_end', (end, pickupEnd) => end >= pickupEnd))
    .withMessage('Delivery cannot end before the pickup window ends'),
];
