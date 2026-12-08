import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, uploadFile } from '@/lib/api';
import { orderKeys } from '@/features/orders/api';

export const complaintKeys = {
  all: ['complaints'],
  list: (params) => ['complaints', 'list', params],
  detail: (id) => ['complaints', 'detail', id],
};

/**
 * GET /complaints (the complaints on the caller's own orders, as buyer or farmer), paged, newest first. Params:
 * `status` (open | farmer_responded | resolved) and `page`. Item: { id, order_id, order_number, type, description,
 * affected_quantity, unit_code, status, resolution, resolution_reason, refund_id, resolved_at, created_at, updated_at,
 * my_role }.
 */
export function useComplaints(params) {
  return useQuery({
    queryKey: complaintKeys.list(params),
    queryFn: () => api.get('/complaints', { params }),
  });
}

/**
 * GET /complaints/:id: the list item plus `responses` [{ id, author_role: buyer | farmer | admin, body, created_at }]
 * oldest first, and `evidence` [{ attachment_id, response_id (null for the complaint's own photos), mime_type, byte_size,
 * created_at }]. Anyone but the two parties gets 404 COMPLAINT_NOT_FOUND.
 */
export function useComplaint(id) {
  return useQuery({
    queryKey: complaintKeys.detail(id),
    queryFn: () => api.get(`/complaints/${id}`),
    enabled: Boolean(id),
  });
}

/** What a complaint step changes: the complaints, the order (its acceptance status), the dashboards and the bell. */
function useComplaintChanged() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: complaintKeys.all }),
      queryClient.invalidateQueries({ queryKey: orderKeys.all }),
      queryClient.invalidateQueries({ queryKey: ['dashboards'] }),
      queryClient.invalidateQueries({ queryKey: ['notifications'] }),
    ]);
}

/**
 * POST /orders/:id/complaints, multipart (the buyer, inside the inspection period). Call with `{ orderId, formData,
 * onProgress }`; the form has `type`, `description`, `affected_quantity` and up to five `evidence` files. 201 returns
 * the complaint (same shape as GET /complaints/:id). Errors: 409 INSPECTION_PERIOD_ENDED, COMPLAINT_ALREADY_RAISED,
 * DELIVERY_ALREADY_ACCEPTED, DELIVERY_NOT_AWAITING_ACCEPTANCE; 422 VALIDATION_FAILED (also AFFECTED_QUANTITY_TOO_LARGE
 * on `affected_quantity`); 429 RATE_LIMITED.
 */
export function useCreateComplaint() {
  const changed = useComplaintChanged();
  return useMutation({
    mutationFn: ({ orderId, formData, onProgress }) =>
      uploadFile(`/orders/${orderId}/complaints`, formData, { onProgress }),
    onSettled: changed,
  });
}

/**
 * POST /complaints/:id/responses, multipart (either party, until the complaint is resolved). Call with `{ id, formData,
 * onProgress }`; the form has `body` and up to five `evidence` files. 201 returns the response. Errors: 404
 * COMPLAINT_NOT_FOUND, 409 COMPLAINT_ALREADY_RESOLVED, 422 VALIDATION_FAILED, 429 RATE_LIMITED.
 */
export function useAddComplaintResponse() {
  const changed = useComplaintChanged();
  return useMutation({
    mutationFn: ({ id, formData, onProgress }) =>
      uploadFile(`/complaints/${id}/responses`, formData, { onProgress }),
    onSettled: changed,
  });
}

/**
 * GET /complaints/:id/evidence/:attachment_id -> { url, expires_at }: a short link to one private photo. It is fetched
 * when the user clicks, never earlier, and never cached (it expires). Errors: 404 EVIDENCE_NOT_FOUND.
 */
export function useEvidenceLink() {
  return useMutation({
    mutationFn: ({ id, attachmentId }) => api.get(`/complaints/${id}/evidence/${attachmentId}`),
    gcTime: 0,
  });
}
