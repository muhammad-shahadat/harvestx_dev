import { body, query } from 'express-validator';
import { MONEY_MAX } from '../utils/decimalText.js';
import {
  atLeastOneOf,
  bodyDistrictId,
  bodyUpazilaId,
  decimalText,
  isActive,
  pagination,
  paramIntId,
  queryDistrictId,
} from './commonFields.js';

const MAX_SMALLINT = 32_767;

const flag = (field) =>
  body(field)
    .optional()
    .isBoolean({ strict: true })
    .withMessage(`${field} must be true or false`)
    .bail()
    .toBoolean(true);

const isActiveQuery = query('is_active')
  .optional()
  .isIn(['true', 'false'])
  .withMessage('is_active must be true or false')
  .bail()
  .toBoolean(true);

const queryDistrict = (field) =>
  query(field)
    .optional()
    .isInt({ min: 1, max: MAX_SMALLINT })
    .withMessage('District must be a positive whole number')
    .bail()
    .toInt();

export const listServiceAreasValidator = [queryDistrictId(), isActiveQuery, ...pagination];

export const createServiceAreaValidator = [
  bodyDistrictId(),
  // Left out or null: the whole district.
  bodyUpazilaId(body('upazila_id').optional({ values: 'null' })),
  flag('supports_pickup'),
  flag('supports_delivery'),
  isActive(),
];

export const updateServiceAreaValidator = [
  paramIntId(),
  atLeastOneOf(['supports_pickup', 'supports_delivery', 'is_active']),
  flag('supports_pickup'),
  flag('supports_delivery'),
  isActive(),
];

export const listDeliveryRoutesValidator = [
  queryDistrict('origin_district_id'),
  queryDistrict('destination_district_id'),
  isActiveQuery,
  ...pagination,
];

const baseFee = (chain) =>
  decimalText(chain, 'Base fee', { scale: 2, min: '0', max: MONEY_MAX });

export const createDeliveryRouteValidator = [
  bodyDistrictId(body('origin_district_id')),
  bodyDistrictId(body('destination_district_id')),
  isActive(),
  baseFee(body('base_fee').optional({ values: 'null' })),
];

// On update, null clears the fee.
export const updateDeliveryRouteValidator = [
  paramIntId(),
  atLeastOneOf(['is_active', 'base_fee']),
  isActive(),
  baseFee(
    body('base_fee')
      .optional()
      .if((value) => value !== null),
  ),
];
