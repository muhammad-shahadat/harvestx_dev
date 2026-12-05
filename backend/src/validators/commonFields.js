import createHttpError from 'http-errors';
import { body, param, query } from 'express-validator';
import { describeDecimal, isDecimalText } from '../utils/decimalText.js';

const MAX_INT = 2_147_483_647;
const MAX_SMALLINT = 32_767;

// Cc only: Bengali text legitimately uses the invisible joiners of other classes.
const NO_CONTROL_CHARS = /^[^\p{Cc}]+$/u;
// Long texts such as policies keep their line breaks and tabs.
const NO_CONTROL_CHARS_EXCEPT_LINES = /^(?:[^\p{Cc}]|[\t\n\r])+$/u;
const MOBILE_NUMBER = /^(\+?88)?01[3-9]\d{8}$/;
// An instant must say which time zone it is in; a bare local time would be read as UTC.
export const ZONED_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;
const EARLIEST_INSTANT = Date.UTC(2000, 0, 1);
const LATEST_INSTANT = Date.UTC(2100, 0, 1);

// Not an express-validator chain: a chain on the whole body would put unknown keys into
// matchedData.
export const atLeastOneOf = (fields) => (req, res, next) => {
  if (fields.some((field) => req.body?.[field] !== undefined)) {
    next();
    return;
  }
  next(
    createHttpError(422, 'Validation failed', {
      code: 'VALIDATION_FAILED',
      errors: [{ field: '', message: `Send at least one of: ${fields.join(', ')}` }],
    }),
  );
};

// For a choice of targets, such as a chat from a listing or from an offer.
export const exactlyOneOf = (fields) => (req, res, next) => {
  const sent = fields.filter((field) => req.body?.[field] !== undefined && req.body[field] !== null);
  if (sent.length === 1) {
    next();
    return;
  }
  next(
    createHttpError(422, 'Validation failed', {
      code: 'VALIDATION_FAILED',
      errors: [{ field: '', message: `Send exactly one of: ${fields.join(', ')}` }],
    }),
  );
};

// A bigint id kept as text. 18 digits always fit.
export const BIGINT_ID = /^[1-9]\d{0,17}$/;

export const bigintCursor = (chain) =>
  chain.optional().isString().bail().matches(BIGINT_ID).withMessage('Cursor has the wrong format');

export const longText = (chain, label, max) =>
  chain
    .isString()
    .withMessage(`${label} is required`)
    .bail()
    .trim()
    .isLength({ min: 1, max })
    .withMessage(`${label} must be 1 to ${max} characters`)
    .bail()
    .matches(NO_CONTROL_CHARS_EXCEPT_LINES)
    .withMessage(`${label} has characters that are not allowed`);

// Money, rates and quantities: text in and text out (see utils/decimalText.js).
export const decimalText = (chain, label, options) =>
  chain.custom((value) => isDecimalText(value, options)).withMessage(describeDecimal(label, options));

export const isoInstant = (chain, label) =>
  chain
    .isString()
    .withMessage(`${label} is required`)
    .bail()
    .matches(ZONED_TIME)
    .withMessage(`${label} must be an ISO 8601 time ending in Z or an offset such as +06:00`)
    .bail()
    // strict also refuses days that do not exist, such as 30 February.
    .isISO8601({ strict: true, strictSeparator: true })
    .withMessage(`${label} is not a real date and time`)
    .bail()
    .custom((value) => {
      const time = Date.parse(value);
      return time >= EARLIEST_INSTANT && time < LATEST_INSTANT;
    })
    .withMessage(`${label} must be between the years 2000 and 2099`);

// Date.parse alone would read zoneless text as local time and roll a day that does not exist, such
// as 30 February, into the next month.
const isRealDay = (value) => {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

export const timeOf = (value) =>
  typeof value === 'string' && ZONED_TIME.test(value) && isRealDay(value)
    ? Date.parse(value)
    : Number.NaN;

// Compares a body instant with another one. A field that failed its own checks reports itself; the
// comparison then passes, so one mistake gives one error.
export const compareInstant = (otherField, test) => (value, { req }) => {
  const other = timeOf(req.body?.[otherField]);
  return Number.isNaN(other) || test(timeOf(value), other);
};

export const laterThan = (otherField) => compareInstant(otherField, (end, start) => end > start);

export const endsInFuture = (value) => timeOf(value) > Date.now();

export const isActive = () =>
  body('is_active')
    .optional()
    .isBoolean({ strict: true })
    .withMessage('is_active must be true or false')
    .bail()
    .toBoolean(true);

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

// The same for text that keeps its line breaks.
export const clearableLongText = (field, label, max) =>
  body(field)
    .optional()
    .customSanitizer((value) =>
      typeof value === 'string' ? value.trim() || null : value,
    )
    .custom(
      (value) =>
        value === null ||
        (typeof value === 'string' &&
          [...value].length <= max &&
          NO_CONTROL_CHARS_EXCEPT_LINES.test(value)),
    )
    .withMessage(`${label} must be at most ${max} characters of plain text`);

// A calendar day, kept as YYYY-MM-DD text.
export const calendarDate = (chain, label) =>
  chain
    .isString()
    .withMessage(`${label} is required`)
    .bail()
    .matches(/^20\d{2}-\d{2}-\d{2}$/)
    .withMessage(`${label} must be a date such as 2026-01-31`)
    .bail()
    .isISO8601({ strict: true })
    .withMessage(`${label} is not a real date`);

const idRange = (chain, label, max) =>
  chain
    .isInt({ min: 1, max })
    .withMessage(`${label} must be a positive whole number`)
    .bail()
    .toInt();

export const bodyDistrictId = (chain = body('district_id')) =>
  idRange(chain, 'District', MAX_SMALLINT);
export const bodyUpazilaId = (chain = body('upazila_id')) => idRange(chain, 'Upazila', MAX_INT);
export const bodyCropId = (chain = body('crop_id')) => idRange(chain, 'Crop', MAX_INT);
export const bodyUnitId = (chain = body('unit_id')) => idRange(chain, 'Unit', MAX_INT);
export const paramDistrictId = () => idRange(param('id'), 'District', MAX_SMALLINT);
// For integer and serial primary keys.
export const paramIntId = (name = 'id', label = 'Id') => idRange(param(name), label, MAX_INT);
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
