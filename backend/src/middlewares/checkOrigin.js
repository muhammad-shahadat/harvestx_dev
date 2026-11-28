import createHttpError from 'http-errors';
import { env } from '../config/env.js';

// For routes that act on a cookie. Browsers send Origin on every cross-site POST, so a
// request without it did not come from another site's page.
export const checkOrigin = (req, res, next) => {
  const origin = req.get('origin');
  if (origin && !env.corsOrigins.includes(origin)) {
    next(createHttpError(403, 'This origin is not allowed', { code: 'ORIGIN_NOT_ALLOWED' }));
    return;
  }
  next();
};
