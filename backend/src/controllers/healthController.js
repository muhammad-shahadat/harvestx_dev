import createHttpError from 'http-errors';
import { withTx } from '../config/db.js';
import { pingDatabase } from '../models/healthModel.js';
import { successResponse } from '../utils/response.js';

export const handleHealth = (req, res) => {
  successResponse(res, { message: 'Process is up', payload: { status: 'ok' } });
};

export const handleReady = async (req, res) => {
  try {
    await withTx(pingDatabase);
  } catch (error) {
    throw createHttpError(503, 'Database is not answering', {
      code: 'DATABASE_UNAVAILABLE',
      cause: error,
    });
  }
  successResponse(res, { message: 'Database answers', payload: { status: 'ready' } });
};
