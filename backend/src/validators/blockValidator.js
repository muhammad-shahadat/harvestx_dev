import { param } from 'express-validator';
import { pagination } from './commonFields.js';

export const blockUserValidator = [
  param('user_id').isUUID().withMessage('User id has the wrong format'),
];

export const listBlocksValidator = [...pagination];
