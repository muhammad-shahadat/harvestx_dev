import { body, query } from 'express-validator';
import {
  bigintCursor,
  exactlyOneOf,
  longText,
  pagination,
  paramUuid,
} from './commonFields.js';

// Long enough for a detailed offer, short enough that masking stays cheap.
export const MESSAGE_MAX_LENGTH = 2000;

export const startConversationValidator = [
  body('listing_id')
    .optional({ values: 'null' })
    .isUUID()
    .withMessage('Listing id has the wrong format'),
  body('offer_id').optional({ values: 'null' }).isUUID().withMessage('Offer id has the wrong format'),
  exactlyOneOf(['listing_id', 'offer_id']),
];

export const listConversationsValidator = [...pagination];

export const conversationIdValidator = [paramUuid()];

export const listMessagesValidator = [
  paramUuid(),
  bigintCursor(query('cursor')),
  query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('Limit must be 1 to 100')
    .bail()
    .toInt(),
];

export const sendMessageValidator = [
  paramUuid(),
  longText(body('body'), 'Message', MESSAGE_MAX_LENGTH),
];
