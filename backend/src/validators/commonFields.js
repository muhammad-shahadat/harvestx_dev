import { body, param, query } from 'express-validator';

const MAX_INT = 2_147_483_647;
const MAX_SMALLINT = 32_767;

// Cc only: Bengali text legitimately uses the invisible joiners of other classes.
const NO_CONTROL_CHARS = /^[^\p{Cc}]+$/u;
const MOBILE_NUMBER = /^(\+?88)?01[3-9]\d{8}$/;

// isString comes first everywhere: later validators would accept arrays element by element.
export const requiredText = (chain, label, max) =>
  chain
    .isString()
    .withMessage(`${label} is required`)
    .bail()
    .trim()
    .isLength({ min: 1, max })
    .withMessage(`${label} must be 1 to ${max} characters`)
    .bail()
    .matches(NO_CONTROL_CHARS)
    .withMessage(`${label} has characters that are not allowed`);

export const fullName = (chain = body('full_name')) => requiredText(chain, 'Full name', 100);

export const mobileNumber = (chain = body('mobile_number').optional()) =>
  chain
    .isString()
    .withMessage('Mobile number must be text')
    .bail()
    .trim()
    .matches(MOBILE_NUMBER)
    .withMessage('Enter a Bangladesh mobile number');

export const preferredLanguage = () =>
  body('preferred_language')
    .optional()
    .isIn(['bn', 'en'])
    .withMessage('Language must be bn or en');

// Text that may be left out, or cleared with null. An empty string also clears it.
export const clearableText = (field, label, max) =>
  body(field)
    .optional()
    .customSanitizer((value) =>
      typeof value === 'string' ? value.trim() || null : value,
    )
    .custom(
      (value) =>
        value === null ||
        (typeof value === 'string' && [...value].length <= max && NO_CONTROL_CHARS.test(value)),
    )
    .withMessage(`${label} must be at most ${max} characters of plain text`);

const idRange = (chain, label, max) =>
  chain
    .isInt({ min: 1, max })
    .withMessage(`${label} must be a positive whole number`)
    .bail()
    .toInt();

export const bodyDistrictId = () => idRange(body('district_id'), 'District', MAX_SMALLINT);
export const bodyUpazilaId = () => idRange(body('upazila_id'), 'Upazila', MAX_INT);
export const paramDistrictId = () => idRange(param('id'), 'District', MAX_SMALLINT);
export const queryDistrictId = () =>
  idRange(query('district_id').optional(), 'District', MAX_SMALLINT);

export const paramUuid = () => param('id').isUUID().withMessage('Id has the wrong format');

export const pagination = [
  query('page')
    .optional()
    .isInt({ min: 1, max: 100_000 })
    .withMessage('Page must be a positive whole number')
    .bail()
    .toInt(),
  query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('Limit must be 1 to 100')
    .bail()
    .toInt(),
];
