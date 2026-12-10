// FR-13, FR-14, FR-15c. Every function runs inside the caller's transaction and takes the acting
// user's id from req.user.
import createHttpError from 'http-errors';
import { onCommit } from '../config/db.js';
import {
  findBuyerConversation,
  findConversationById,
  insertConversation,
  lockConversationForParty,
  markConversationRead,
  recordMessageSent,
} from '../models/conversationModel.js';
import { lockOfferForBuyer, markOfferLocked } from '../models/demandOfferModel.js';
import { findLiveListingTerms } from '../models/listingBrowseModel.js';
import { insertMaskingEvent } from '../models/maskingEventModel.js';
import { hasUnreadFrom, insertMessage } from '../models/messageModel.js';
import { markEntityNotificationsRead } from '../models/notificationModel.js';
import { findBuyerProfile } from '../models/profileModel.js';
import { isBlockedBetween } from '../models/userBlockModel.js';
import { maskText } from '../utils/mask.js';
import { notifyUser } from './notificationService.js';
import { emitToUser } from './realtimeService.js';

export const MESSAGE_NOTIFICATION = 'message.received';

const conversationNotFound = () =>
  createHttpError(404, 'Conversation not found', { code: 'CONVERSATION_NOT_FOUND' });

// The same answer whoever blocked whom, so the sender does not learn which side it was.
const chatBlocked = () =>
  createHttpError(403, 'You cannot message this user', { code: 'CHAT_BLOCKED' });

// FR-13a, FR-13b, FR-4d, FR-41e. Returns the existing thread when there is one, so a buyer
// never gets two threads about the same listing or offer.
export const startConversation = async (client, buyerId, { listingId = null, offerId = null }) => {
  if (!(await findBuyerProfile(client, buyerId))) {
    throw createHttpError(403, 'Only approved buyers can start a chat', {
      code: 'BUYER_PROFILE_REQUIRED',
    });
  }

  const existing = await findBuyerConversation(client, buyerId, { listingId, offerId });
  if (existing) {
    return { conversation: await findPresented(client, buyerId, existing.id), created: false };
  }

  let farmerId;
  if (listingId) {
    // Only a live listing can start a chat (FR-12d); the view also requires an active farmer.
    const listing = await findLiveListingTerms(client, listingId);
    if (!listing) {
      throw createHttpError(404, 'Listing not found', { code: 'LISTING_NOT_FOUND' });
    }
    farmerId = listing.farmer_id;
  } else {
    const offer = await lockOfferForBuyer(client, buyerId, offerId);
    if (!offer || !offer.farmer_can_trade) {
      throw createHttpError(404, 'Offer not found', { code: 'OFFER_NOT_FOUND' });
    }
    farmerId = offer.farmer_id;
  }

  if (await isBlockedBetween(client, buyerId, farmerId)) {
    throw chatBlocked();
  }

  const inserted = await insertConversation(client, { buyerId, farmerId, listingId, offerId });
  if (offerId) {
    await markOfferLocked(client, offerId);
  }
  // A parallel start won the insert; its row is committed by now and is the same thread.
  const id = inserted?.id ?? (await findBuyerConversation(client, buyerId, { listingId, offerId })).id;
  return { conversation: await findPresented(client, buyerId, id), created: Boolean(inserted) };
};

// Whether the other side blocked the caller is not shown as such; it only turns can_send off.
const presentConversation = ({ blocked_me: blockedMe, ...conversation }) => ({
  ...conversation,
  can_send: !blockedMe && !conversation.blocked_by_me,
});

const findPresented = async (client, userId, conversationId) =>
  presentConversation(await findConversationById(client, userId, conversationId));

export const getConversation = async (client, userId, conversationId) => {
  const conversation = await findConversationById(client, userId, conversationId);
  if (!conversation) {
    throw conversationNotFound();
  }
  return presentConversation(conversation);
};

// FR-13d, FR-14a, FR-14b, FR-14d, FR-14e, FR-15c, FR-37a.
export const sendMessage = async (client, senderId, conversationId, text) => {
  // The lock comes before the block check, so a block committed meanwhile is seen.
  const conversation = await lockConversationForParty(client, senderId, conversationId);
  if (!conversation) {
    throw conversationNotFound();
  }
  const recipientId =
    conversation.buyer_id === senderId ? conversation.farmer_id : conversation.buyer_id;
  if (await isBlockedBetween(client, senderId, recipientId)) {
    throw chatBlocked();
  }

  // Masked before it is stored or delivered; the raw text is never written anywhere.
  const { text: body, kinds } = maskText(text);
  const recipientHadUnread = await hasUnreadFrom(client, conversationId, senderId);
  const message = await insertMessage(client, {
    conversationId,
    senderId,
    body,
    wasMasked: kinds.length > 0,
  });
  if (kinds.length > 0) {
    await insertMaskingEvent(client, {
      userId: senderId,
      context: 'message',
      sourceId: String(message.id),
      kinds,
    });
  }
  await recordMessageSent(client, conversationId, senderId);
  if (!recipientHadUnread) {
    await notifyUser(client, {
      userId: recipientId,
      type: MESSAGE_NOTIFICATION,
      params: { conversation_id: conversationId, sender_id: senderId },
      entityType: 'conversation',
      entityId: conversationId,
    });
  }

  // API_PLAN §14: both participants, so the sender's other devices update too.
  onCommit(client, () => {
    emitToUser(conversation.buyer_id, 'message.created', message);
    emitToUser(conversation.farmer_id, 'message.created', message);
  });
  return message;
};

// FR-13d, FR-37b.
export const readConversation = async (client, userId, conversationId) => {
  const read = await markConversationRead(client, userId, conversationId);
  if (!read) {
    throw conversationNotFound();
  }
  await markEntityNotificationsRead(client, userId, {
    type: MESSAGE_NOTIFICATION,
    entityType: 'conversation',
    entityId: conversationId,
  });
  return read;
};

// FR-13g, decision 11: the listing and its asking price; the buyer types the rest.
export const getOrderDraft = async (client, buyerId, conversationId) => {
  const conversation = await findConversationById(client, buyerId, conversationId);
  // The farmer of the thread has no order to place, so for them it does not exist.
  if (!conversation || conversation.my_role !== 'buyer') {
    throw conversationNotFound();
  }
  // FR-41i: POST /orders refuses it too.
  if (conversation.offer?.status === 'removed') {
    throw createHttpError(404, 'Offer not found', { code: 'OFFER_NOT_FOUND' });
  }
  const listingId = conversation.listing_id ?? conversation.offer?.listing_id ?? null;
  if (!listingId) {
    throw createHttpError(409, 'The farmer has not linked a listing to this offer yet', {
      code: 'OFFER_LISTING_REQUIRED',
    });
  }
  const listing = await findLiveListingTerms(client, listingId);
  if (!listing || listing.farmer_id !== conversation.counterpart.id) {
    throw createHttpError(409, 'This listing is not available for orders now', {
      code: 'LISTING_NOT_AVAILABLE',
    });
  }
  const { farmer_id: farmerId, id, ...terms } = listing;
  return {
    conversation_id: conversation.id,
    offer_id: conversation.offer_id,
    listing_id: id,
    farmer_id: farmerId,
    ...terms,
    offer: conversation.offer,
    quantity: null,
    proposed_price: null,
  };
};
