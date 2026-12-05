import { body, query } from 'express-validator';
import { POOL_STATUSES, SHORTFALL_CHOICES } from '../config/aggregation.js';
import { QUANTITY_MAX, REASON_MAX } from '../config/orders.js';
import {
  bodyCropId,
  bodyDistrictId,
  clearableLongText,
  decimalText,
  pagination,
  paramUuid,
  queryDistrictId,
} from './commonFields.js';

const MAX_INT = 2_147_483_647;

const queryCropId = () =>
  query('crop_id')
    .optional()
    .isInt({ min: 1, max: MAX_INT })
    .withMessage('Crop must be a positive whole number')
    .bail()
    .toInt();

const reason = () => clearableLongText('reason', 'Reason', REASON_MAX);

// FR-16a. A threshold is in kg (FR-16b).
export const listThresholdsValidator = [
  queryDistrictId(),
  queryCropId(),
  query('is_active')
    .optional()
    .isIn(['true', 'false'])
    .withMessage('is_active must be true or false')
    .bail()
    .toBoolean(true),
  ...pagination,
];

export const setThresholdValidator = [
  bodyDistrictId(),
  bodyCropId(),
  decimalText(body('min_kg'), 'Minimum kg', { scale: 3, min: '0.001', max: QUANTITY_MAX }),
  reason(),
];

export const deactivateThresholdValidator = [paramUuid(), reason()];

// FR-18c.
export const shortfallChoiceValidator = [
  paramUuid(),
  body('choice')
    .isIn(SHORTFALL_CHOICES)
    .withMessage(`Choice must be one of: ${SHORTFALL_CHOICES.join(', ')}`),
];

// FR-17c, FR-17f.
export const listPoolsValidator = [
  query('status')
    .optional()
    .isIn(POOL_STATUSES)
    .withMessage(`status must be one of: ${POOL_STATUSES.join(', ')}`),
  queryDistrictId(),
  queryCropId(),
  ...pagination,
];

export const closePoolValidator = [paramUuid(), reason()];
