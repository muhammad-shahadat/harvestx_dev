import { body } from 'express-validator';
import { MAX_PACKAGES, PACKAGING_MAX, PICKUP_LOCATION_MAX } from '../config/delivery.js';
import {
  endsInFuture,
  isoInstant,
  laterThan,
  longText,
  paramUuid,
  requiredText,
} from './commonFields.js';

// FR-27c, FR-27d. Structured pickup fields are not masked (FR-14f).
export const savePickupPreparationValidator = [
  paramUuid(),
  requiredText(body('pickup_location'), 'Pickup location', PICKUP_LOCATION_MAX),
  isoInstant(body('pickup_window_start'), 'Pickup window start'),
  isoInstant(body('pickup_window_end'), 'Pickup window end')
    .bail()
    .custom(laterThan('pickup_window_start'))
    .withMessage('The pickup window must end after it starts')
    .bail()
    .custom(endsInFuture)
    .withMessage('The pickup window must end in the future'),
  longText(body('packaging_details'), 'Packaging details', PACKAGING_MAX),
  body('package_count')
    .isInt({ min: 1, max: MAX_PACKAGES })
    .withMessage(`Package count must be a whole number from 1 to ${MAX_PACKAGES}`)
    .bail()
    .toInt(),
];
