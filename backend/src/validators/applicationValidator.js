import { body, param, query } from 'express-validator';
import { APPLICATION_KINDS, APPLICATION_STATUSES } from '../config/applications.js';
import {
  bodyDistrictId,
  bodyUpazilaId,
  fullName,
  mobileNumber,
  pagination,
  paramUuid,
  requiredText,
} from './commonFields.js';

const BUSINESS_TYPES = ['wholesaler', 'retailer', 'restaurant', 'hotel', 'other'];
const BENGALI_ZERO = 0x09e6;

// Cards are typed with Bengali digits, spaces or hyphens; one form is stored.
const toCardDigits = (value) =>
  typeof value === 'string'
    ? value
        .replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - BENGALI_ZERO))
        .replace(/[\s-]/g, '')
    : value;

const cardNumber = () =>
  body('farmer_card_number')
    .isString()
    .withMessage('Farmer card number is required')
    .bail()
    .customSanitizer(toCardDigits)
    .matches(/^[0-9]{6,20}$/)
    .withMessage('Farmer card number must be 6 to 20 digits');

// FR-3a
export const farmerApplicationValidator = [
  fullName(),
  bodyDistrictId(),
  bodyUpazilaId(),
  requiredText(body('farm_address'), 'Farm address', 300),
  cardNumber(),
];

// FR-4a
export const buyerApplicationValidator = [
  requiredText(body('business_name'), 'Business name', 150),
  body('business_type')
    .isString()
    .withMessage('Business type is required')
    .bail()
    .isIn(BUSINESS_TYPES)
    .withMessage(`Business type must be one of: ${BUSINESS_TYPES.join(', ')}`),
  requiredText(body('contact_person'), 'Contact person', 100),
  mobileNumber(body('mobile')),
  requiredText(body('address_line'), 'Address line', 300),
  bodyDistrictId(),
  bodyUpazilaId(),
];

export const listOwnApplicationsValidator = pagination;

const oneOf = (field, values, label) =>
  query(field)
    .optional()
    .isString()
    .bail()
    .isIn(values)
    .withMessage(`${label} is not one of the allowed values`);

export const listApplicationsValidator = [
  oneOf('status', APPLICATION_STATUSES, 'Status'),
  oneOf('kind', APPLICATION_KINDS, 'Kind'),
  ...pagination,
];

export const applicationIdValidator = [paramUuid()];

export const applicationDocumentValidator = [
  paramUuid(),
  param('attachment_id').isUUID().withMessage('Id has the wrong format'),
];

export const applicationReasonValidator = [
  paramUuid(),
  requiredText(body('reason'), 'Reason', 500),
];
