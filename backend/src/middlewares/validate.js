import createHttpError from 'http-errors';
import { validationResult } from 'express-validator';

// Only the field name and message go back: echoing the value could return a password.
export const validate = (req, res, next) => {
  const result = validationResult(req);
  if (result.isEmpty()) {
    next();
    return;
  }

  const errors = result
    .array({ onlyFirstError: true })
    .map((error) => ({ field: error.path ?? '', message: String(error.msg) }));

  next(createHttpError(422, 'Validation failed', { code: 'VALIDATION_FAILED', errors }));
};
