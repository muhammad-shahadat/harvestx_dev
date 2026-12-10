import createHttpError from 'http-errors';
import multer from 'multer';
import { IMAGE_HARD_MAX_BYTES } from '../config/businessSettings.js';

// A safety ceiling for what is held in memory. The real size limit is the image_max_bytes
// business setting, checked after parsing.
const HARD_MAX_FILE_BYTES = IMAGE_HARD_MAX_BYTES;
const MAX_FIELD_BYTES = 2 * 1024;
const MAX_TEXT_FIELDS = 12;

// `fields` is multer's list: [{ name, maxCount }]. Nothing is written to disk.
export const uploadImages = (fields, { fieldSize = MAX_FIELD_BYTES } = {}) => {
  const files = fields.reduce((total, field) => total + field.maxCount, 0);
  const parse = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: HARD_MAX_FILE_BYTES,
      files,
      fields: MAX_TEXT_FIELDS,
      fieldSize,
      parts: files + MAX_TEXT_FIELDS,
    },
  }).fields(fields);

  return (req, res, next) => {
    parse(req, res, (error) => {
      // Multer's own errors are mapped by the error handler. Anything else here is a broken
      // multipart body, which is the client's mistake and not a 500.
      if (error && error.name !== 'MulterError') {
        next(createHttpError(400, 'The upload could not be read', { code: 'UPLOAD_REJECTED' }));
        return;
      }
      next(error);
    });
  };
};
