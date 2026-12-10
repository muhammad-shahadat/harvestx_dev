import { body } from 'express-validator';
import {
  GRADES,
  MAX_PACKAGES,
  PICKUP_CLOCK_SKEW_MS,
  SHIPMENT_NOTES_MAX,
} from '../config/delivery.js';
import { QUANTITY_MAX } from '../config/orders.js';
import {
  clearableLongText,
  decimalText,
  isoInstant,
  paramUuid,
  timeOf,
} from './commonFields.js';

// FR-28a to FR-28c. Multipart when there are handover photos, so every value may arrive as text.
// The weight in kg is not accepted: the server works it out from the order's unit. Nothing collected
// is a failed pickup (POST /logistics/shipments/:id/failed-attempts), so the quantity is above 0.
export const pickupRecordValidator = [
  paramUuid(),
  isoInstant(body('picked_up_at').optional({ values: 'null' }), 'Pickup time')
    .bail()
    .custom((value) => timeOf(value) <= Date.now() + PICKUP_CLOCK_SKEW_MS)
    .withMessage('The pickup time cannot be in the future'),
  body('package_count')
    .isInt({ min: 1, max: MAX_PACKAGES })
    .withMessage(`Package count must be a whole number from 1 to ${MAX_PACKAGES}`)
    .bail()
    .toInt(),
  decimalText(body('actual_quantity'), 'Actual quantity', {
    scale: 3,
    min: '0.001',
    max: QUANTITY_MAX,
  }),
  body('operator_grade')
    .isString()
    .bail()
    .isIn(GRADES)
    .withMessage(`operator_grade must be one of: ${GRADES.join(', ')}`),
  // A multipart form sends text, so "true" and "false" count as well; nothing else does.
  body('farmer_acknowledged')
    .custom((value) => [true, false, 'true', 'false'].includes(value))
    .withMessage('farmer_acknowledged must be true or false')
    .bail()
    .customSanitizer((value) => value === true || value === 'true'),
  clearableLongText('notes', 'Notes', SHIPMENT_NOTES_MAX),
];
