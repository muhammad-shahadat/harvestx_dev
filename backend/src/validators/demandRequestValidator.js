import { body, query } from 'express-validator';
import { DEMAND_NOTE_MAX } from '../config/demand.js';
import { QUANTITY_MAX } from '../config/orders.js';
import { MONEY_MAX } from '../utils/decimalText.js';
import {
  bodyCropId,
  bodyDistrictId,
  bodyUnitId,
  bodyUpazilaId,
  calendarDate,
  clearableLongText,
  decimalText,
  pagination,
  paramUuid,
  queryDistrictId,
  requiredText,
} from './commonFields.js';

const MAX_REASON = 500;
const MAX_INT = 2_147_483_647;

// FR-41a. Whether the date is past is decided in SQL, against today in Dhaka.
export const createDemandRequestValidator = [
  bodyCropId(),
  decimalText(body('quantity'), 'Quantity', { scale: 3, min: '0.001', max: QUANTITY_MAX }),
  bodyUnitId(),
  bodyDistrictId(),
  bodyUpazilaId(),
  calendarDate(body('required_by'), 'Required-by date'),
  decimalText(body('max_price_per_unit').optional({ values: 'null' }), 'Maximum price', {
    scale: 2,
    min: '0.01',
    max: MONEY_MAX,
  }),
  clearableLongText('notes', 'Notes', DEMAND_NOTE_MAX),
];

// FR-41b.
export const listOpenDemandRequestsValidator = [
  queryDistrictId(),
  query('crop_id')
    .optional()
    .isInt({ min: 1, max: MAX_INT })
    .withMessage('Crop must be a positive whole number')
    .bail()
    .toInt(),
  ...pagination,
];

export const listOwnDemandValidator = pagination;
export const demandIdValidator = [paramUuid()];
export const demandOffersValidator = [paramUuid(), ...pagination];
export const removeDemandValidator = [
  paramUuid(),
  requiredText(body('reason'), 'Reason', MAX_REASON),
];
