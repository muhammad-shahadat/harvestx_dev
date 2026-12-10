import { body, query } from 'express-validator';
import { LISTING_STATUSES, PHOTO_DECISIONS } from '../config/listings.js';
import { pagination, paramUuid, requiredText } from './commonFields.js';

const MAX_REASON = 500;

export const reviewListingsValidator = [
  query('status')
    .optional()
    .isString()
    .bail()
    .isIn(LISTING_STATUSES)
    .withMessage('Status is not one of the allowed values'),
  query('has_pending_revision')
    .optional()
    .isString()
    .bail()
    .isIn(['true', 'false'])
    .withMessage('has_pending_revision must be true or false')
    .bail()
    .toBoolean(true),
  ...pagination,
];

export const reviewIdValidator = [paramUuid()];

export const flaggedImagesValidator = pagination;

export const reviewReasonValidator = [
  paramUuid(),
  requiredText(body('reason'), 'Reason', MAX_REASON),
];

// FR-36b, FR-36h: a refusal says why; an approval may.
export const photoDecisionValidator = [
  paramUuid(),
  body('decision')
    .isString()
    .withMessage('Decision is required')
    .bail()
    .isIn(PHOTO_DECISIONS)
    .withMessage(`Decision must be one of: ${PHOTO_DECISIONS.join(', ')}`),
  requiredText(
    body('reason').if(
      (value, { req }) => value !== undefined || req.body?.decision !== 'approved',
    ),
    'Reason',
    MAX_REASON,
  ),
];
