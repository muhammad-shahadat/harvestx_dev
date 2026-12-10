import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, uploadFile } from '@/lib/api';

export const supportKeys = {
  all: ['support'],
  list: (params) => ['support', 'list', params],
  detail: (id) => ['support', 'detail', id],
};

/** The values of the backend's support_status enum. */
export const SUPPORT_STATUSES = ['open', 'in_progress', 'waiting_on_user', 'resolved', 'closed'];

/**
 * GET /support-requests (the caller's own), paged, newest first. Params: `status` and `page`. Item: { id, subject,
 * status, order_id, order_number, conversation_id, created_at, updated_at }.
 */
export function useSupportRequests(params) {
  return useQuery({
    queryKey: supportKeys.list(params),
    queryFn: () => api.get('/support-requests', { params }),
  });
}

/**
 * GET /support-requests/:id: the list item plus `messages` [{ id, is_staff, body, created_at, attachments: [{ id,
 * mime_type, byte_size }] }], oldest first. The requester is not told which staff member wrote a reply. Someone else's
 * request is 404 SUPPORT_REQUEST_NOT_FOUND.
 */
export function useSupportRequest(id) {
  return useQuery({
    queryKey: supportKeys.detail(id),
    queryFn: () => api.get(`/support-requests/${id}`),
    enabled: Boolean(id),
  });
}

/** What a support step changes: the requests and the bell. */
function useSupportChanged() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: supportKeys.all }),
      queryClient.invalidateQueries({ queryKey: ['notifications'] }),
    ]);
}

/**
 * POST /support-requests, multipart. Call with `{ formData, onProgress }`; the form has `subject`, `body`, optional
 * `order_id` and `conversation_id` (the caller's own) and up to five `attachments` files. 201 returns the request (same
 * shape as GET /support-requests/:id). Errors: 404 ORDER_NOT_FOUND, CONVERSATION_NOT_FOUND; 422 VALIDATION_FAILED;
 * 429 RATE_LIMITED.
 */
export function useCreateSupportRequest() {
  const changed = useSupportChanged();
  return useMutation({
    mutationFn: ({ formData, onProgress }) => uploadFile('/support-requests', formData, { onProgress }),
    onSettled: changed,
  });
}

/**
 * POST /support-requests/:id/messages, multipart. Call with `{ id, formData, onProgress }`; the form has `body` and up
 * to five `attachments` files. 201 returns the whole request. Errors: 404 SUPPORT_REQUEST_NOT_FOUND, 409
 * SUPPORT_REQUEST_CLOSED, 422 VALIDATION_FAILED, 429 RATE_LIMITED.
 */
export function useAddSupportMessage() {
  const changed = useSupportChanged();
  return useMutation({
    mutationFn: ({ id, formData, onProgress }) =>
      uploadFile(`/support-requests/${id}/messages`, formData, { onProgress }),
    onSettled: changed,
  });
}

/**
 * GET /support-requests/:id/attachments/:attachment_id -> { url, expires_at }: a short link to one private file. Fetched
 * when the user clicks and never kept, since it expires. Errors: 404 ATTACHMENT_NOT_FOUND.
 */
export function useSupportAttachmentLink() {
  return useMutation({
    mutationFn: ({ id, attachmentId }) => api.get(`/support-requests/${id}/attachments/${attachmentId}`),
    gcTime: 0,
  });
}
