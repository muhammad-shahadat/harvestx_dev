import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import { countConversations, findConversations } from '../models/conversationModel.js';
import { findMessages } from '../models/messageModel.js';
import {
  getConversation,
  getOrderDraft,
  readConversation,
  sendMessage,
  startConversation,
} from '../services/conversationService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const DEFAULT_MESSAGE_LIMIT = 20;

export const handleStartConversation = async (req, res) => {
  const { listing_id: listingId = null, offer_id: offerId = null } = matchedData(req);
  const { conversation, created } = await withTx((client) =>
    startConversation(client, req.user.id, { listingId, offerId }),
  );
  successResponse(res, {
    status: created ? 201 : 200,
    message: created ? 'Conversation started' : 'Conversation already exists',
    payload: conversation,
  });
};

export const handleListConversations = async (req, res) => {
  const page = toPage(matchedData(req));
  const payload = await withTx(async (client) => {
    const total = await countConversations(client, req.user.id);
    return pagedPayload(await findConversations(client, req.user.id, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleGetConversation = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getConversation(client, req.user.id, id));
  successResponse(res, { payload });
};

// FR-13d: an offline participant catches up here. Newest first, cursor on id.
export const handleListMessages = async (req, res) => {
  const { id, cursor = null, limit = DEFAULT_MESSAGE_LIMIT } = matchedData(req);
  const rows = await withTx(async (client) => {
    // An outsider and a missing conversation look the same (FR-40g).
    await getConversation(client, req.user.id, id);
    return findMessages(client, req.user.id, id, { cursor, limit: limit + 1 });
  });
  const items = rows.slice(0, limit);
  successResponse(res, {
    payload: { items, next_cursor: rows.length > limit ? items.at(-1).id : null },
  });
};

// FR-14d: the sender is told when contact details were hidden.
export const handleSendMessage = async (req, res) => {
  const { id, body } = matchedData(req);
  const message = await withTx((client) => sendMessage(client, req.user.id, id, body));
  successResponse(res, {
    status: 201,
    message: message.was_masked
      ? 'Message sent; contact details or links were hidden'
      : 'Message sent',
    payload: message,
  });
};

export const handleReadConversation = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => readConversation(client, req.user.id, id));
  successResponse(res, { message: 'Marked as read', payload });
};

export const handleGetOrderDraft = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getOrderDraft(client, req.user.id, id));
  successResponse(res, { payload });
};
