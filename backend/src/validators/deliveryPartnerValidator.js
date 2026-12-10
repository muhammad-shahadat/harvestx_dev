import { body, query } from 'express-validator';
import {
  PARTNER_NAME_MAX,
  PARTNER_NOTES_MAX,
  VEHICLE_REG_MAX,
  VEHICLE_TYPE_MAX,
} from '../config/delivery.js';
import { DELIVERY_PARTNER_FIELDS } from '../models/deliveryPartnerModel.js';
import {
  atLeastOneOf,
  clearableLongText,
  clearableText,
  isActive,
  mobileNumber,
  pagination,
  paramUuid,
  requiredText,
} from './commonFields.js';

export const listDeliveryPartnersValidator = [
  query('is_active')
    .optional()
    .isIn(['true', 'false'])
    .withMessage('is_active must be true or false')
    .bail()
    .toBoolean(true),
  ...pagination,
];

const details = () => [
  clearableText('vehicle_type', 'Vehicle type', VEHICLE_TYPE_MAX),
  clearableText('vehicle_reg', 'Vehicle registration', VEHICLE_REG_MAX),
  clearableLongText('notes', 'Notes', PARTNER_NOTES_MAX),
];

// FR-27b: name, contact and vehicle.
export const createDeliveryPartnerValidator = [
  requiredText(body('name'), 'Name', PARTNER_NAME_MAX),
  mobileNumber(body('contact_phone')),
  ...details(),
];

export const updateDeliveryPartnerValidator = [
  paramUuid(),
  atLeastOneOf(DELIVERY_PARTNER_FIELDS),
  requiredText(body('name').optional(), 'Name', PARTNER_NAME_MAX),
  mobileNumber(body('contact_phone').optional()),
  ...details(),
  isActive(),
];
