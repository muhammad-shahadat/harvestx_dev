import { query } from 'express-validator';
import { pagination, paramIntId, requiredText } from './commonFields.js';

const idFilter = (name, label, max = 2_147_483_647) =>
  query(name)
    .optional()
    .isString()
    .bail()
    .isInt({ min: 1, max })
    .withMessage(`${label} must be a positive whole number`)
    .bail()
    .toInt();

export const searchListingsValidator = [
  requiredText(query('q').optional(), 'Search', 100),
  idFilter('district_id', 'District', 32_767),
  idFilter('upazila_id', 'Upazila'),
  idFilter('crop_id', 'Crop'),
  ...pagination,
];

// For the lists under /upazilas/:id.
export const upazilaListValidator = [paramIntId('id', 'Upazila'), ...pagination];
