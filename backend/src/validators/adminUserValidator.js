import { body, query } from 'express-validator';
import { ACCOUNT_STATUSES, USER_ROLES } from '../config/staff.js';
import { pagination, paramUuid, requiredText } from './commonFields.js';

const oneOf = (field, values, label) =>
  query(field)
    .optional()
    .isString()
    .bail()
    .isIn(values)
    .withMessage(`${label} is not one of the allowed values`);

export const listUsersValidator = [
  oneOf('role', USER_ROLES, 'Role'),
  oneOf('status', ACCOUNT_STATUSES, 'Status'),
  requiredText(query('q').optional(), 'Search text', 100),
  ...pagination,
];

export const userIdValidator = [paramUuid()];

export const restrictionValidator = [paramUuid(), requiredText(body('reason'), 'Reason', 500)];
