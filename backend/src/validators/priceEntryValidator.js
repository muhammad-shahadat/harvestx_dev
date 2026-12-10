import { body, query } from 'express-validator';
import { MONEY_MAX } from '../utils/decimalText.js';
import {
  atLeastOneOf,
  bodyCropId,
  bodyUnitId,
  calendarDate,
  decimalText,
  pagination,
  paramUuid,
  requiredText,
} from './commonFields.js';

const PRICE_TYPES = ['retail', 'farm_gate'];
const FIELDS = [
  'price_type',
  'crop_id',
  'market_id',
  'price',
  'unit_id',
  'observed_on',
  'source',
];

const priceType = (chain) =>
  chain.isIn(PRICE_TYPES).withMessage('Price type must be retail or farm_gate');

const marketId = (chain) =>
  chain
    .isInt({ min: 1, max: 2_147_483_647 })
    .withMessage('Market must be a positive whole number')
    .bail()
    .toInt();

const fields = (optional) => {
  const field = (name) => (optional ? body(name).optional() : body(name));
  return [
    priceType(field('price_type')),
    bodyCropId(field('crop_id')),
    marketId(field('market_id')),
    decimalText(field('price'), 'Price', { scale: 2, min: '0.01', max: MONEY_MAX }),
    bodyUnitId(field('unit_id')),
    calendarDate(field('observed_on'), 'Observation date'),
    requiredText(field('source'), 'Source', 200),
  ];
};

const idQuery = (name, label) =>
  query(name)
    .optional()
    .isInt({ min: 1, max: 2_147_483_647 })
    .withMessage(`${label} must be a positive whole number`)
    .bail()
    .toInt();

export const listPriceEntriesValidator = [
  priceType(query('price_type').optional()),
  idQuery('crop_id', 'Crop'),
  idQuery('market_id', 'Market'),
  ...pagination,
];

export const createPriceEntryValidator = fields(false);

export const correctPriceEntryValidator = [
  paramUuid(),
  atLeastOneOf(FIELDS),
  ...fields(true),
  requiredText(body('reason'), 'Reason', 500),
];

export const expirePriceEntryValidator = [
  paramUuid(),
  requiredText(body('reason').optional(), 'Reason', 500),
];

export const priceEntryRevisionsValidator = [paramUuid(), ...pagination];
