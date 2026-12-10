import { body, param } from 'express-validator';
import { longText } from './commonFields.js';

export const POLICY_KINDS = ['cancellation', 'adjustment', 'settlement'];
const BODY_MAX = 20_000;

const kind = (chain) =>
  chain
    .isIn(POLICY_KINDS)
    .withMessage(`Kind must be one of: ${POLICY_KINDS.join(', ')}`);

export const policyVersionValidator = [
  kind(param('kind')),
  param('version')
    .isInt({ min: 1, max: 2_147_483_647 })
    .withMessage('Version must be a positive whole number')
    .bail()
    .toInt(),
];

export const createPolicyValidator = [
  kind(body('kind')),
  longText(body('body_bn'), 'Bengali text', BODY_MAX),
  longText(body('body_en'), 'English text', BODY_MAX),
];
