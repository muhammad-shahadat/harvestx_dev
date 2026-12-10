import { Router } from 'express';
import {
  handleGetConversation,
  handleGetOrderDraft,
  handleListConversations,
  handleListMessages,
  handleReadConversation,
  handleSendMessage,
  handleStartConversation,
} from '../controllers/conversationController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireActiveAccount, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { chatMessageLimiter, conversationStartLimiter } from '../middlewares/rateLimit.js';
import { validate } from '../middlewares/validate.js';
import {
  conversationIdValidator,
  listConversationsValidator,
  listMessagesValidator,
  sendMessageValidator,
  startConversationValidator,
} from '../validators/conversationValidator.js';

// Chats are private (FR-40g). Every route below `/:id` is for the two participants only, which
// the model queries check; anyone else gets 404.
const conversationRoute = Router();

conversationRoute.use(noStore, authenticate);

// FR-13b, FR-13c, FR-2e: only active buyers start chats; farmers reply.
conversationRoute.post(
  '/',
  requireRole('buyer'),
  requireActiveAccount,
  conversationStartLimiter,
  startConversationValidator,
  validate,
  handleStartConversation,
);
conversationRoute.get(
  '/',
  requireRole('buyer', 'farmer'),
  listConversationsValidator,
  validate,
  handleListConversations,
);
conversationRoute.get('/:id', conversationIdValidator, validate, handleGetConversation);
conversationRoute.get('/:id/messages', listMessagesValidator, validate, handleListMessages);
conversationRoute.post(
  '/:id/messages',
  chatMessageLimiter,
  sendMessageValidator,
  validate,
  handleSendMessage,
);
conversationRoute.post('/:id/read', conversationIdValidator, validate, handleReadConversation);
conversationRoute.get('/:id/order-draft', conversationIdValidator, validate, handleGetOrderDraft);

export default conversationRoute;
