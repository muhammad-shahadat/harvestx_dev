import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { notificationKeys } from '@/features/notifications/api';
import { insertMessage } from '@/features/chat/messages';

const MESSAGE_PAGE = 20;

export const chatKeys = {
  all: ['chats'],
  lists: ['chats', 'list'],
  list: (page) => ['chats', 'list', page],
  detail: (id) => ['chats', 'detail', id],
  messages: (id) => ['chats', 'messages', id],
  draft: (id) => ['chats', 'order-draft', id],
  blocks: ['chats', 'blocks'],
};

/**
 * GET /conversations (paged). Item: { id, listing_id, offer_id, created_at, last_message_at, my_role, my_last_read_at,
 * crop_id, crop_name_bn, crop_name_en, counterpart: { id, full_name, role, is_verified_farmer, business_name,
 * business_type }, unread_count }. There is no last message text in the list.
 */
export function useConversations(page) {
  return useQuery({
    queryKey: chatKeys.list(page),
    queryFn: () => api.get('/conversations', { params: { page } }),
    placeholderData: keepPreviousData,
  });
}

/**
 * GET /conversations/:id. The list fields plus `listing` { id, status, is_live } or null, `offer` { id, demand_id, status,
 * quantity, unit_id, unit_code, price_per_unit, available_on, listing_id } or null, `blocked_by_me`, `can_send`.
 */
export function useConversation(id) {
  return useQuery({ queryKey: chatKeys.detail(id), queryFn: () => api.get(`/conversations/${id}`) });
}

/** GET /conversations/:id/messages: cursor list, newest first. Item: { id, conversation_id, sender_id, body, was_masked, created_at }. */
export function useMessages(id) {
  return useInfiniteQuery({
    queryKey: chatKeys.messages(id),
    queryFn: ({ pageParam }) => api.get(`/conversations/${id}/messages`, { params: { limit: MESSAGE_PAGE, cursor: pageParam } }),
    initialPageParam: undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
}

/** Adds a message to the open thread's cache once, whether it came from the socket or from the send answer. */
export function addMessageToCache(queryClient, message) {
  queryClient.setQueryData(chatKeys.messages(message.conversation_id), (data) => insertMessage(data, message));
}

/** POST /conversations/:id/messages { body } -> the saved message. Errors: 403 CHAT_BLOCKED, 429 RATE_LIMITED. */
export function useSendMessage(id) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body) => api.post(`/conversations/${id}/messages`, { body }),
    onSuccess: (message) => {
      addMessageToCache(queryClient, message);
      queryClient.invalidateQueries({ queryKey: chatKeys.lists });
    },
    onError: (err) => {
      // A block changes what the thread allows: read the conversation again.
      if (err?.code === 'CHAT_BLOCKED') queryClient.invalidateQueries({ queryKey: chatKeys.detail(id) });
    },
  });
}

/** POST /conversations/:id/read. The server also reads the thread's `message.received` notifications. */
export function useMarkConversationRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) => api.post(`/conversations/${id}/read`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: chatKeys.lists });
      queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    },
  });
}

/** POST /conversations { listing_id } -> the conversation (201 new, 200 existing). Errors: 403 CHAT_BLOCKED, 404. */
export function useStartConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (listingId) => api.post('/conversations', { listing_id: listingId }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chatKeys.lists }),
  });
}

/**
 * GET /conversations/:id/order-draft (buyer only). Errors: 409 OFFER_LISTING_REQUIRED, 409 LISTING_NOT_AVAILABLE,
 * 404 OFFER_NOT_FOUND. Used here only to know whether the "Make an order" button can work; FE-Step 12 reads the terms.
 */
export function useOrderDraft(id, enabled) {
  return useQuery({ queryKey: chatKeys.draft(id), queryFn: () => api.get(`/conversations/${id}/order-draft`), enabled, retry: false });
}

/** GET /users/me/blocks (paged). Item: { user_id, full_name, role, business_name, created_at }. */
export function useBlocks(page) {
  return useQuery({
    queryKey: [...chatKeys.blocks, page],
    queryFn: () => api.get('/users/me/blocks', { params: { page } }),
    placeholderData: keepPreviousData,
  });
}

/** PUT /users/me/blocks/:user_id (idempotent). */
export function useBlockUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId) => api.put(`/users/me/blocks/${userId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chatKeys.all }),
  });
}

/** DELETE /users/me/blocks/:user_id. */
export function useUnblockUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId) => api.delete(`/users/me/blocks/${userId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chatKeys.all }),
  });
}
