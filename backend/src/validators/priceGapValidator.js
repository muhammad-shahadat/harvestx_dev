import { query } from 'express-validator';
import { decimalText, pagination, paramIntId } from './commonFields.js';

export const listPriceGapsValidator = pagination;

export const cropPriceGapValidator = [
  paramIntId('id', 'Crop'),
  decimalText(query('quantity_kg').optional(), 'Quantity', {
    scale: 3,
    min: '0.001',
    max: '1000000',
  }),
];
