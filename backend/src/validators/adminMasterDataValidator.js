import { body } from 'express-validator';
import {
  atLeastOneOf,
  bodyDistrictId,
  bodyUpazilaId,
  decimalText,
  isActive,
  paramDistrictId,
  paramIntId,
  requiredText,
} from './commonFields.js';

const NAME_MAX = 100;
const UNIT_CODE = /^[a-z][a-z0-9_]{0,39}$/;

// Names are required on create and optional on update.
const names = (optional) => [
  requiredText(optional ? body('name_bn').optional() : body('name_bn'), 'Bengali name', NAME_MAX),
  requiredText(optional ? body('name_en').optional() : body('name_en'), 'English name', NAME_MAX),
];

// numeric(12,4), above 0 (FR-16b).
const kgEquivalent = (chain) =>
  decimalText(chain, 'kg equivalent', { scale: 4, min: '0.0001', max: '99999999.9999' });

const isDhakaReference = () =>
  body('is_dhaka_reference')
    .optional()
    .isBoolean({ strict: true })
    .withMessage('is_dhaka_reference must be true or false')
    .bail()
    .toBoolean(true);

export const createCropValidator = names(false);

export const updateCropValidator = [
  paramIntId('id', 'Crop'),
  atLeastOneOf(['name_bn', 'name_en', 'is_active']),
  ...names(true),
  isActive(),
];

export const createCropAliasValidator = [
  paramIntId('id', 'Crop'),
  requiredText(body('alias'), 'Alias', NAME_MAX),
  body('lang').isIn(['bn', 'en']).withMessage('Language must be bn or en'),
];

export const cropAliasIdValidator = [paramIntId('id', 'Crop'), paramIntId('alias_id', 'Alias')];

export const createUnitValidator = [
  body('code')
    .isString()
    .withMessage('Code is required')
    .bail()
    .matches(UNIT_CODE)
    .withMessage('Code must be lowercase letters, digits and "_", starting with a letter'),
  ...names(false),
  kgEquivalent(body('kg_equivalent')),
];

export const updateUnitValidator = [
  paramIntId('id', 'Unit'),
  atLeastOneOf(['name_bn', 'name_en', 'kg_equivalent', 'is_active']),
  ...names(true),
  kgEquivalent(body('kg_equivalent').optional()),
  isActive(),
];

export const updateDistrictValidator = [
  paramDistrictId(),
  atLeastOneOf(['name_bn', 'name_en']),
  ...names(true),
];

export const createUpazilaValidator = [bodyDistrictId(), ...names(false)];

export const updateUpazilaValidator = [
  paramIntId('id', 'Upazila'),
  atLeastOneOf(['name_bn', 'name_en']),
  ...names(true),
];

export const createMarketValidator = [
  ...names(false),
  bodyDistrictId(),
  bodyUpazilaId(body('upazila_id').optional({ values: 'null' })),
  isDhakaReference(),
];

export const updateMarketValidator = [
  paramIntId('id', 'Market'),
  atLeastOneOf(['name_bn', 'name_en', 'upazila_id', 'is_dhaka_reference', 'is_active']),
  ...names(true),
  // null removes the upazila; anything else must be one in the market's district.
  bodyUpazilaId(body('upazila_id').optional().if((value) => value !== null)),
  isDhakaReference(),
  isActive(),
];
