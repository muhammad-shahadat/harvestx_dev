import { body, param } from 'express-validator';
import { CAPTURE_SOURCES } from '../config/listings.js';
import { isoInstant, paramUuid } from './commonFields.js';

// The most image_max_count can be set to.
const MAX_PHOTOS = 10;
const COORDINATE = /^-?\d{1,3}(\.\d{1,15})?$/;

// FR-10c, FR-10g: a gallery photo may have no position, but half a position means nothing.
const coordinate = (field, other, label, limit) => {
  const message = `${label} must be a number from -${limit} to ${limit}, sent with both coordinates`;
  return body(field)
    .if((value, { req }) => value !== undefined || req.body?.[other] !== undefined)
    .isString()
    .withMessage(message)
    .bail()
    .matches(COORDINATE)
    .withMessage(message)
    .bail()
    .isFloat({ min: -limit, max: limit })
    .withMessage(message);
};

export const uploadPhotoValidator = [
  paramUuid(),
  body('capture_source')
    .isString()
    .withMessage('Capture source is required')
    .bail()
    .isIn(CAPTURE_SOURCES)
    .withMessage(`Capture source must be one of: ${CAPTURE_SOURCES.join(', ')}`),
  isoInstant(body('captured_at').optional(), 'Captured at'),
  coordinate('gps_lat', 'gps_lng', 'Latitude', 90),
  coordinate('gps_lng', 'gps_lat', 'Longitude', 180),
];

export const listingPhotoIdValidator = [
  paramUuid(),
  param('photo_id').isUUID().withMessage('Id has the wrong format'),
];

export const photoOrderValidator = [
  paramUuid(),
  body('photo_ids')
    .isArray({ min: 1, max: MAX_PHOTOS })
    .withMessage(`photo_ids must be a list of 1 to ${MAX_PHOTOS} ids`),
  body('photo_ids.*')
    .isString()
    .withMessage('Id has the wrong format')
    .bail()
    .isUUID()
    .withMessage('Id has the wrong format'),
];
