import { param, query } from 'express-validator';

// A bigint id kept as text. 18 digits always fit.
const BIGINT_ID = /^[1-9]\d{0,17}$/;

export const listNotificationsValidator = [
  query('cursor')
    .optional()
    .isString()
    .bail()
    .matches(BIGINT_ID)
    .withMessage('Cursor has the wrong format'),
  query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('Limit must be 1 to 100')
    .bail()
    .toInt(),
];

export const notificationIdValidator = [
  param('id').matches(BIGINT_ID).withMessage('Id has the wrong format'),
];
