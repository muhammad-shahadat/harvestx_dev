import { body } from 'express-validator';
import {
  atLeastOneOf,
  bodyDistrictId,
  bodyUpazilaId,
  clearableText,
  fullName,
  mobileNumber,
  pagination,
  paramUuid,
  preferredLanguage,
  requiredText,
} from './commonFields.js';

const PROFILE_FIELDS = ['full_name', 'mobile_number', 'preferred_language'];
const ADDRESS_FIELDS = [
  'label',
  'district_id',
  'upazila_id',
  'address_line',
  'landmark',
  'purpose',
  'is_default',
];

const purpose = () =>
  body('purpose')
    .optional()
    .isIn(['pickup', 'delivery', 'both'])
    .withMessage('Purpose must be pickup, delivery or both');

const isDefault = () =>
  body('is_default')
    .optional()
    .isBoolean({ strict: true })
    .withMessage('is_default must be true or false');

const label = () => clearableText('label', 'Label', 50);
const landmark = () => clearableText('landmark', 'Landmark', 200);
const addressLine = (chain) => requiredText(chain, 'Address line', 300);

export const updateMeValidator = [
  atLeastOneOf(PROFILE_FIELDS),
  fullName(body('full_name').optional()),
  // null removes the number; anything else must be a valid one.
  mobileNumber(body('mobile_number').optional().if((value) => value !== null)),
  preferredLanguage(),
];

export const listAddressesValidator = pagination;

// FR-14f: address fields are not masked.
export const createAddressValidator = [
  label(),
  bodyDistrictId(),
  bodyUpazilaId(),
  addressLine(body('address_line')),
  landmark(),
  purpose(),
  isDefault(),
];

export const updateAddressValidator = [
  paramUuid(),
  atLeastOneOf(ADDRESS_FIELDS),
  label(),
  bodyDistrictId().optional(),
  bodyUpazilaId().optional(),
  addressLine(body('address_line').optional()),
  landmark(),
  purpose(),
  isDefault(),
];

export const addressIdValidator = [paramUuid()];
