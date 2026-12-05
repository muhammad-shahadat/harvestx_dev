import { body, query } from 'express-validator';
import { MAX_ORDERS_PER_RUN, RUN_STATUSES, VEHICLE_REG_MAX } from '../config/delivery.js';
import {
  bodyDistrictId,
  calendarDate,
  clearableText,
  pagination,
  paramUuid,
  queryDistrictId,
} from './commonFields.js';

const uuid = (chain, label) =>
  chain.isString().bail().isUUID().withMessage(`${label} is required as an id`);

// Compared with each other and sorted for locking, so one spelling.
const orderId = (chain) => uuid(chain, 'Order').bail().toLowerCase();

export const listDeliveryRunsValidator = [
  query('status')
    .optional()
    .isIn(RUN_STATUSES)
    .withMessage(`status must be one of: ${RUN_STATUSES.join(', ')}`),
  calendarDate(query('run_date').optional(), 'Run date'),
  queryDistrictId(),
  uuid(query('partner_id').optional(), 'Delivery partner'),
  ...pagination,
];

export const deliveryRunIdValidator = [paramUuid()];

// FR-23f, FR-27a.
export const createDeliveryRunValidator = [
  uuid(body('partner_id'), 'Delivery partner'),
  calendarDate(body('run_date'), 'Run date'),
  bodyDistrictId(),
  // Left out or null: the partner's own vehicle.
  clearableText('vehicle_reg', 'Vehicle registration', VEHICLE_REG_MAX),
  body('order_ids')
    .isArray({ min: 1, max: MAX_ORDERS_PER_RUN })
    .withMessage(`Send 1 to ${MAX_ORDERS_PER_RUN} order ids`)
    .bail()
    .custom((ids) => new Set(ids.map((id) => String(id).toLowerCase())).size === ids.length)
    .withMessage('The same order is listed twice'),
  orderId(body('order_ids.*')),
];

export const addRunShipmentValidator = [paramUuid(), orderId(body('order_id'))];
