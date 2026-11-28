import createHttpError from 'http-errors';

// Messages are fixed so that table, column and row details never reach the client.
const PG_ERRORS = {
  23505: [409, 'DUPLICATE_RECORD', 'The record already exists'],
  23503: [409, 'REFERENCE_CONFLICT', 'The request conflicts with a related record'],
  23514: [422, 'CONSTRAINT_VIOLATION', 'A value is not allowed'],
  '22P02': [422, 'INVALID_VALUE', 'A value has the wrong format'],
  42501: [403, 'FORBIDDEN', 'This action is not allowed'],
  40001: [409, 'CONCURRENT_UPDATE', 'The record changed at the same time; try again'],
  '40P01': [409, 'CONCURRENT_UPDATE', 'The record changed at the same time; try again'],
};

const BODY_ERRORS = {
  'entity.parse.failed': [400, 'INVALID_JSON', 'The request body is not valid JSON'],
  'entity.too.large': [413, 'PAYLOAD_TOO_LARGE', 'The request body is too large'],
};

const MULTER_TOO_LARGE = ['LIMIT_FILE_SIZE', 'LIMIT_FIELD_VALUE'];

const STATUS_CODES = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  422: 'UNPROCESSABLE',
  429: 'TOO_MANY_REQUESTS',
  500: 'INTERNAL_ERROR',
  503: 'SERVICE_UNAVAILABLE',
};

const isStableCode = (code) => typeof code === 'string' && /^[A-Z][A-Z0-9_]*$/.test(code);

const describeError = (error) => {
  if (BODY_ERRORS[error.type]) {
    const [status, code, message] = BODY_ERRORS[error.type];
    return { status, code, message };
  }

  if (error.name === 'MulterError') {
    const status = MULTER_TOO_LARGE.includes(error.code) ? 413 : 400;
    return { status, code: 'UPLOAD_REJECTED', message: error.message };
  }

  if (!error.status && PG_ERRORS[error.code]) {
    const [status, code, message] = PG_ERRORS[error.code];
    return { status, code, message };
  }

  const status = error.status >= 400 && error.status < 600 ? error.status : 500;
  const code = (error.status && isStableCode(error.code) && error.code) || STATUS_CODES[status] || 'ERROR';
  let message = error.expose ? error.message : 'Request failed';
  if (status >= 500) {
    message = 'Something went wrong';
  }
  return { status, code, message, errors: error.errors };
};

export const notFoundHandler = (req, res, next) => {
  next(createHttpError(404, 'Route not found', { code: 'ROUTE_NOT_FOUND' }));
};

// Express recognises an error handler by its four parameters.
export const errorHandler = (error, req, res, next) => {
  const { status, code, message, errors = [] } = describeError(error ?? {});

  if (status >= 500) {
    console.error(error);
  }
  // A half-sent response cannot be replaced; Express closes the connection.
  if (res.headersSent) {
    next(error);
    return;
  }

  res.status(status).json({ success: false, code, message, errors });
};
