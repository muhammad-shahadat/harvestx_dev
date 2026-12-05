import { body, query } from 'express-validator';
import { NOTE_MAX, ORDER_STATUSES, PAYMENT_STATUSES, QUANTITY_MAX } from '../config/orders.js';
import { MONEY_MAX } from '../utils/decimalText.js';
import {
  bigintCursor,
  calendarDate,
  clearableLongText,
  decimalText,
  pagination,
  paramUuid,
  requiredText,
} from './commonFields.js';

const uuid = (chain, label) => chain.isUUID().withMessage(`${label} is required as an id`);

// GET /listings/:id/delivery-check
export const deliveryCheckValidator = [paramUuid(), uuid(query('address_id'), 'Address')];

// FR-19c. Only these fields are read: any amount the client sends, such as a total, is dropped by
// matchedData, because the server computes every charge (FR-19c, FR-21a). The unit is the
// listing's (decision 12).
export const createOrderValidator = [
  uuid(body('listing_id'), 'Listing'),
  decimalText(body('quantity'), 'Quantity', { scale: 3, min: '0.001', max: QUANTITY_MAX }),
  // Left out or null: the listing's asking price (FR-19d).
  decimalText(body('proposed_price').optional({ values: 'null' }), 'Proposed price', {
    scale: 2,
    min: '0.01',
    max: MONEY_MAX,
  }),
  uuid(body('address_id'), 'Address'),
  calendarDate(body('requested_delivery_date'), 'Requested delivery date'),
  clearableLongText('note', 'Note', NOTE_MAX),
  uuid(body('conversation_id').optional({ values: 'null' }), 'Conversation'),
];

const orderStatus = (field) =>
  query(field)
    .optional()
    .isIn(ORDER_STATUSES)
    .withMessage(`${field} must be one of: ${ORDER_STATUSES.join(', ')}`);

export const listOrdersValidator = [orderStatus('status'), ...pagination];

export const orderIdValidator = [paramUuid()];

export const orderHistoryValidator = [
  paramUuid(),
  bigintCursor(query('cursor')),
  query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('Limit must be 1 to 100')
    .bail()
    .toInt(),
];

export const listAdminOrdersValidator = [
  orderStatus('order_status'),
  query('payment_status')
    .optional()
    .isIn(PAYMENT_STATUSES)
    .withMessage(`payment_status must be one of: ${PAYMENT_STATUSES.join(', ')}`),
  uuid(query('user_id').optional(), 'User'),
  requiredText(query('order_number').optional(), 'Order number', 30),
  ...pagination,
];
