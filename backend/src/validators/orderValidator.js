import { body, query } from 'express-validator';
import {
  NOTE_MAX,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  POLICY_KINDS,
  QUANTITY_MAX,
  REASON_MAX,
} from '../config/orders.js';
import { MONEY_MAX } from '../utils/decimalText.js';
import {
  atLeastOneOf,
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

// With an offer as the source, the listing and the quantity may be left to the offer (FR-41e).
const requiredWithoutOffer = (value, { req }) =>
  (value ?? null) !== null || (req.body?.offer_id ?? null) === null;

// FR-19c. Only these fields are read: any amount the client sends, such as a total, is dropped by
// matchedData, because the server computes every charge (FR-19c, FR-21a). The unit is the
// listing's (decision 12).
export const createOrderValidator = [
  uuid(body('listing_id').if(requiredWithoutOffer), 'Listing'),
  decimalText(body('quantity').if(requiredWithoutOffer), 'Quantity', {
    scale: 3,
    min: '0.001',
    max: QUANTITY_MAX,
  }),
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
  // FR-41e: an order from a demand offer. A chat about an offer already names it.
  uuid(body('offer_id').optional({ values: 'null' }), 'Offer')
    .bail()
    .custom((value, { req }) => (req.body.conversation_id ?? null) === null)
    .withMessage('Send an offer or a conversation, not both'),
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

// FR-22a, FR-28g, FR-31f: the policy versions the farmer read (GET /orders/:id/policies).
const MAX_INT = 2_147_483_647;
const policyVersions = POLICY_KINDS.map((kind) =>
  body(`policy_versions.${kind}`)
    .isInt({ min: 1, max: MAX_INT })
    .withMessage(`The ${kind} policy version you read is required`)
    .bail()
    .toInt(),
);

const reason = () => clearableLongText('reason', 'Reason', REASON_MAX);

// FR-20b.
export const acceptOrderValidator = [paramUuid(), ...policyVersions];

export const rejectOrderValidator = [paramUuid(), reason()];

// FR-20b: quantity, price or date; at least one. The unit stays the listing's (decision 12).
export const proposeChangesValidator = [
  paramUuid(),
  atLeastOneOf(['quantity', 'unit_price', 'delivery_date']),
  decimalText(body('quantity').optional({ values: 'null' }), 'Quantity', {
    scale: 3,
    min: '0.001',
    max: QUANTITY_MAX,
  }),
  decimalText(body('unit_price').optional({ values: 'null' }), 'Unit price', {
    scale: 2,
    min: '0.01',
    max: MONEY_MAX,
  }),
  calendarDate(body('delivery_date').optional({ values: 'null' }), 'Delivery date'),
  ...policyVersions,
];

// FR-20d: the buyer names the proposal they answer, so a newer one is never confirmed unseen.
export const confirmChangesValidator = [paramUuid(), uuid(body('proposal_id'), 'Proposal')];

export const declineChangesValidator = [
  paramUuid(),
  uuid(body('proposal_id'), 'Proposal'),
  reason(),
];

// FR-22b.
export const cancelOrderValidator = [paramUuid(), reason()];

// FR-36e: staff always say why. A paid order also needs the refund amount the administrator
// decided, "0" for none (decision 14); the server checks it against what was paid (FR-25c).
export const adminCancelOrderValidator = [
  paramUuid(),
  requiredText(body('reason'), 'Reason', REASON_MAX),
  decimalText(body('refund_amount').optional(), 'Refund amount', {
    scale: 2,
    min: '0',
    max: MONEY_MAX,
  }),
  body('affects_product_value')
    .optional()
    .isBoolean({ strict: true })
    .withMessage('affects_product_value must be true or false')
    .bail()
    .toBoolean(true),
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
