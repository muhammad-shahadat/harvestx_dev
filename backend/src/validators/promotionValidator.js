import { body, query } from 'express-validator';
import { MONEY_MAX } from '../utils/decimalText.js';
import {
  atLeastOneOf,
  bodyCropId,
  bodyDistrictId,
  decimalText,
  isActive,
  isoInstant,
  pagination,
  paramUuid,
  requiredText,
} from './commonFields.js';

const FIELDS = [
  'name',
  'kind',
  'value',
  'starts_at',
  'ends_at',
  'district_id',
  'crop_id',
  'min_subtotal',
  'is_active',
];

// On create, null and a missing field both mean "none". On update, null clears the field.
const nullable = (field, optional) =>
  optional
    ? body(field).optional().if((value) => value !== null)
    : body(field).optional({ values: 'null' });

const fields = (optional) => {
  const required = (field) => (optional ? body(field).optional() : body(field));
  return [
    requiredText(required('name'), 'Name', 100),
    required('kind')
      .isIn(['percent', 'fixed'])
      .withMessage('Kind must be percent or fixed'),
    // A percent above 100 is refused in the service, which also knows a stored kind.
    decimalText(required('value'), 'Value', { scale: 2, min: '0.01', max: MONEY_MAX }),
    isoInstant(required('starts_at'), 'Start'),
    isoInstant(required('ends_at'), 'End'),
    bodyDistrictId(nullable('district_id', optional)),
    bodyCropId(nullable('crop_id', optional)),
    decimalText(nullable('min_subtotal', optional), 'Minimum subtotal', {
      scale: 2,
      min: '0',
      max: MONEY_MAX,
    }),
    isActive(),
  ];
};

export const listPromotionsValidator = [
  query('is_active')
    .optional()
    .isIn(['true', 'false'])
    .withMessage('is_active must be true or false')
    .bail()
    .toBoolean(true),
  ...pagination,
];

export const createPromotionValidator = fields(false);

export const updatePromotionValidator = [paramUuid(), atLeastOneOf(FIELDS), ...fields(true)];
