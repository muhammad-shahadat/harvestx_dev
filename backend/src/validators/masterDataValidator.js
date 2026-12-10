import { query } from 'express-validator';
import { pagination, paramDistrictId, queryDistrictId } from './commonFields.js';

const includeInactive = () =>
  query('include_inactive')
    .optional()
    .isIn(['true', 'false'])
    .withMessage('include_inactive must be true or false');

export const districtUpazilasValidator = [paramDistrictId()];
export const listMasterDataValidator = [...pagination, includeInactive()];
export const listMarketsValidator = [...pagination, includeInactive(), queryDistrictId()];
