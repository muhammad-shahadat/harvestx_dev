import { body, query } from 'express-validator';
import { isDecimalText, MONEY_MAX } from '../utils/decimalText.js';
import {
  atLeastOneOf,
  bodyCropId,
  bodyDistrictId,
  bodyUnitId,
  bodyUpazilaId,
  calendarDate,
  clearableLongText,
  clearableText,
  decimalText,
  pagination,
  paramUuid,
} from './commonFields.js';

// numeric(14,3)
const QUANTITY_MAX = '99999999999.999';
const PACKAGING_TYPES = ['sack', 'crate', 'bag', 'carton', 'bundle', 'loose', 'other'];
const MAX_PACKAGING = 10;
const BIGINT_ID = /^[1-9]\d{0,17}$/;

const OPERATIONAL_FIELDS = [
  'unit_id',
  'available_quantity',
  'min_purchase_quantity',
  'availability_date',
  'asking_price',
  'farmer_grade',
];
const CONTENT_FIELDS = [
  'crop_id',
  'variety',
  'description',
  'district_id',
  'upazila_id',
  'pickup_area',
  'packaging',
];

const optionalIf = (chain, optional) => (optional ? chain.optional() : chain);

const availableQuantity = (optional) =>
  decimalText(optionalIf(body('available_quantity'), optional), 'Available quantity', {
    scale: 3,
    min: '0',
    max: QUANTITY_MAX,
  });

const minPurchaseQuantity = (optional) =>
  decimalText(optionalIf(body('min_purchase_quantity'), optional), 'Minimum purchase quantity', {
    scale: 3,
    min: '0.001',
    max: QUANTITY_MAX,
  });

const availabilityDate = (optional) =>
  calendarDate(optionalIf(body('availability_date'), optional), 'Availability date');

// null means "Price negotiable" (FR-9g).
const askingPrice = () =>
  decimalText(
    body('asking_price')
      .optional()
      .if((value) => value !== null),
    'Asking price',
    { scale: 2, min: '0.01', max: MONEY_MAX },
  );

const farmerGrade = () =>
  body('farmer_grade')
    .optional()
    .custom((value) => value === null || ['A', 'B', 'C'].includes(value))
    .withMessage('Grade must be A, B or C');

const contentText = () => [
  clearableText('variety', 'Variety', 100),
  clearableLongText('description', 'Description', 2000),
  clearableText('pickup_area', 'Pickup area', 200),
];

// FR-9h: every packaging unit states its weight.
const packaging = () => [
  body('packaging')
    .optional()
    .isArray({ max: MAX_PACKAGING })
    .withMessage(`Packaging must be a list of at most ${MAX_PACKAGING}`),
  body('packaging.*.packaging_type')
    .isIn(PACKAGING_TYPES)
    .withMessage(`Packaging type must be one of: ${PACKAGING_TYPES.join(', ')}`),
  decimalText(body('packaging.*.weight_kg'), 'Packaging weight', {
    scale: 3,
    min: '0.001',
    max: QUANTITY_MAX,
  }),
];

export const listListingsValidator = pagination;

export const listingIdValidator = [paramUuid()];

export const createListingValidator = [
  bodyCropId(),
  bodyUnitId(),
  bodyDistrictId(),
  bodyUpazilaId(),
  availableQuantity(false),
  minPurchaseQuantity(false),
  availabilityDate(false),
  askingPrice(),
  farmerGrade(),
  ...contentText(),
  ...packaging(),
];

export const updateListingValidator = [
  paramUuid(),
  atLeastOneOf(OPERATIONAL_FIELDS),
  bodyUnitId().optional(),
  availableQuantity(true),
  minPurchaseQuantity(true),
  availabilityDate(true),
  askingPrice(),
  farmerGrade(),
];

export const updateListingContentValidator = [
  paramUuid(),
  atLeastOneOf(CONTENT_FIELDS),
  bodyCropId().optional(),
  bodyDistrictId().optional(),
  bodyUpazilaId().optional(),
  ...contentText(),
  ...packaging(),
];

// Signed, never zero. The magnitude is checked as text, like every quantity.
export const stockAdjustmentValidator = [
  paramUuid(),
  body('delta')
    .custom(
      (value) =>
        typeof value === 'string' &&
        isDecimalText(value.replace(/^-/, ''), { scale: 3, min: '0.001', max: QUANTITY_MAX }),
    )
    .withMessage('Delta must be text holding a non-zero number with at most 3 decimal places'),
];

export const stockMovementsValidator = [
  paramUuid(),
  query('cursor')
    .optional()
    .isString()
    .bail()
    .matches(BIGINT_ID)
    .withMessage('Cursor has the wrong format'),
  query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('Limit must be 1 to 100')
    .bail()
    .toInt(),
];
