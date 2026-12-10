import { body, param } from 'express-validator';
import { BUSINESS_SETTINGS } from '../config/businessSettings.js';
import { pagination, requiredText } from './commonFields.js';

// A key in the right shape that is not a known setting is a 404, given by the service.
const settingKey = () =>
  param('key')
    .matches(/^[a-z][a-z0-9_.]{0,99}$/)
    .withMessage('Setting key has the wrong format');

// Each key has its own rule (config/businessSettings.js).
const settingValue = () =>
  body('value').custom((value, { req }) => {
    const rule = BUSINESS_SETTINGS.get(req.params.key);
    if (rule && !rule.accepts(value)) {
      throw new Error(rule.message);
    }
    return true;
  });

export const listSettingVersionsValidator = [settingKey(), ...pagination];

export const createSettingVersionValidator = [
  settingKey(),
  settingValue(),
  requiredText(body('reason'), 'Reason', 500),
];
