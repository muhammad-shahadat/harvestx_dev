import { body } from 'express-validator';
import { STAFF_PERMISSIONS, STAFF_ROLES } from '../config/staff.js';
import { staffEmail } from './authValidator.js';
import {
  fullName,
  mobileNumber,
  pagination,
  paramUuid,
  preferredLanguage,
  requiredText,
} from './commonFields.js';

// An empty list is allowed: an account may hold no permission.
const permissions = () =>
  body('permissions')
    .custom(
      (value) =>
        Array.isArray(value) &&
        value.length <= STAFF_PERMISSIONS.length &&
        value.every((item) => STAFF_PERMISSIONS.includes(item)),
    )
    .withMessage('Permissions must be a list of known permission names')
    .bail()
    .customSanitizer((value) => [...new Set(value)]);

export const listStaffValidator = [...pagination];

export const createStaffValidator = [
  staffEmail(),
  fullName(),
  body('role')
    .isString()
    .bail()
    .isIn(STAFF_ROLES)
    .withMessage('Role must be admin or logistics_operator'),
  permissions(),
  mobileNumber(),
  preferredLanguage(),
];

export const staffPermissionsValidator = [paramUuid(), permissions()];

export const staffStatusValidator = [
  paramUuid(),
  requiredText(body('reason').optional(), 'Reason', 500),
];
