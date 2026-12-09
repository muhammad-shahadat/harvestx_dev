import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { complaintKeys } from '@/features/complaints/api';
import { orderKeys } from '@/features/orders/api';

export const adminOrderKeys = {
  all: ['admin', 'orders'],
  list: (params) => ['admin', 'orders', 'list', params],
  detail: (id) => ['admin', 'orders', 'detail', id],
};

export const cancellationKeys = {
  all: ['admin', 'cancellations'],
  list: (params) => ['admin', 'cancellations', 'list', params],
};

export const refundKeys = {
  all: ['admin', 'refunds'],
  list: (params) => ['admin', 'refunds', 'list', params],
};

export const latePaymentKeys = {
  all: ['admin', 'latePayments'],
  list: (params) => ['admin', 'latePayments', 'list', params],
};

export const adminComplaintKeys = {
  all: ['admin', 'complaints'],
  list: (params) => ['admin', 'complaints', 'list', params],
};

/**
 * GET /admin/orders (any of user_management, refunds, payouts, reconciliation, reports). Newest first. Params: `order_status`
 * (NOT `status`: the validator names it order_status), `payment_status`, `user_id` (buyer or farmer), `order_number`
 * (exact), page, limit. Item: { id, order_number, source, listing_id, buyer_id, buyer_name, buyer_business_name,
 * buyer_account_status, farmer_id, farmer_name, farmer_account_status, order_status, payment_status, delivery_status,
 * acceptance_status, crop_*, unit_code, quantity, unit_price, subtotal, total_payable, created_at, updated_at }.
 */
export function useAdminOrders(params) {
  return useQuery({
    queryKey: adminOrderKeys.list(params),
    queryFn: () => api.get('/admin/orders', { params }),
    placeholderData: keepPreviousData,
  });
}

/**
 * GET /admin/orders/:id. The order with `buyer` and `farmer` ({ id, full_name, email, mobile_number, role, account_status }),
 * `buyer_business_name`, `delivery_plan`, `pending_change`, `refund_total`, `payout_state`, deadlines, `snapshots[]` (newest
 * version first; each has the amounts and `delivery_address`) and `history[]` (oldest first: { id, status_kind, from_value,
 * to_value, actor_type, actor_id, actor_role, reason, created_at }). Holds contact details: gcTime 0, never kept.
 */
export function useAdminOrder(id) {
  return useQuery({
    queryKey: adminOrderKeys.detail(id),
    queryFn: () => api.get(`/admin/orders/${id}`),
    gcTime: 0,
  });
}

/** What an order change touches for staff: every admin money list, the order pages and the dashboards. */
function useMoneyChanged() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin'] }),
      queryClient.invalidateQueries({ queryKey: orderKeys.all }),
      queryClient.invalidateQueries({ queryKey: complaintKeys.all }),
      queryClient.invalidateQueries({ queryKey: ['payouts'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboards'] }),
    ]);
}

/**
 * POST /admin/orders/:id/cancel (user_management). Body { reason, refund_amount?, affects_product_value? }. For an order
 * that is paid the refund amount is the money going back; before payment there is none. 409 when the parties are not
 * restricted or the order cannot be cancelled now.
 */
export function useAdminCancelOrder() {
  const changed = useMoneyChanged();
  return useMutation({
    mutationFn: ({ id, ...body }) => api.post(`/admin/orders/${id}/cancel`, body),
    onSettled: changed,
  });
}

/**
 * GET /admin/cancellation-requests (refunds), oldest first. Params: status (pending | approved | rejected), page, limit.
 * Item: { id, order_id, order_number, requested_by, requested_by_role (buyer | farmer | staff), reason, order_stage, status,
 * decided_by, decided_at, decision_note, refund_id, created_at, buyer_id, farmer_id, order_status, payment_status,
 * delivery_status, refund_total, total_payable, paid_total }.
 */
export function useCancellationRequests(params) {
  return useQuery({
    queryKey: cancellationKeys.list(params),
    queryFn: () => api.get('/admin/cancellation-requests', { params }),
    placeholderData: keepPreviousData,
  });
}

/**
 * POST /admin/cancellation-requests/:id/approve. Body { refund_amount (money text, "0" is allowed), affects_product_value?,
 * note (required) }. The server checks the amount against what was paid.
 */
export function useApproveCancellation() {
  const changed = useMoneyChanged();
  return useMutation({
    mutationFn: ({ id, ...body }) => api.post(`/admin/cancellation-requests/${id}/approve`, body),
    onSettled: changed,
  });
}

/** POST /admin/cancellation-requests/:id/reject. Body { note (required) }. The order goes back to where it was. */
export function useRejectCancellation() {
  const changed = useMoneyChanged();
  return useMutation({
    mutationFn: ({ id, note }) => api.post(`/admin/cancellation-requests/${id}/reject`, { note }),
    onSettled: changed,
  });
}

/**
 * GET /admin/refunds (refunds), newest first. Params: status (requested | approved | processed | failed), category
 * (cancellation | shortage | complaint | late_payment | other), order_id, page, limit. Item: { id, order_id, order_number,
 * payment_id, merchant_ref, attempt_no, payment_amount, amount, currency, reason, category, affects_product_value,
 * complaint_id, cancellation_request_id, status, provider_refund_ref, requested_by, approved_by, processed_at,
 * failure_reason, created_at, updated_at }.
 */
export function useAdminRefunds(params, enabled = true) {
  return useQuery({
    queryKey: refundKeys.list(params),
    queryFn: () => api.get('/admin/refunds', { params }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** POST /admin/refunds. Body { payment_id, amount, reason, category (shortage | late_payment | other), affects_product_value }. 201. */
export function useCreateRefund() {
  const changed = useMoneyChanged();
  return useMutation({
    mutationFn: (body) => api.post('/admin/refunds', body),
    onSettled: changed,
  });
}

/** POST /admin/refunds/:id/approve. Body { reason? }. */
export function useApproveRefund() {
  const changed = useMoneyChanged();
  return useMutation({
    mutationFn: ({ id, reason }) => api.post(`/admin/refunds/${id}/approve`, reason ? { reason } : undefined),
    onSettled: changed,
  });
}

/**
 * POST /admin/refunds/:id/process: the server asks the payment gateway and answers { outcome: processed | failed |
 * pending, refund }. It is NEVER retried by the client (mutations do not retry): a second call could pay twice if the
 * first one got through, so after an error the screen reads the refund list again and the admin decides.
 */
export function useProcessRefund() {
  const changed = useMoneyChanged();
  return useMutation({
    mutationFn: (id) => api.post(`/admin/refunds/${id}/process`),
    retry: false,
    onSettled: changed,
  });
}

/**
 * GET /admin/late-payments (refunds), newest first. Params: late_resolution (refund_required | reinstated | refunded),
 * page, limit. Item: { id, order_id, order_number, attempt_no, merchant_ref, provider_txn_id, amount, currency, status,
 * late_resolution, initiated_at, verified_at, order_status, payment_status, buyer_id, farmer_id, listing_id, quantity,
 * unit_code, listing_status, listing_available_quantity }.
 */
export function useLatePayments(params) {
  return useQuery({
    queryKey: latePaymentKeys.list(params),
    queryFn: () => api.get('/admin/late-payments', { params }),
    placeholderData: keepPreviousData,
  });
}

/** POST /admin/payments/:id/reinstate. Body { reason }. 409 (stock short, order not reinstatable) carries the server message. */
export function useReinstatePayment() {
  const changed = useMoneyChanged();
  return useMutation({
    mutationFn: ({ id, reason }) => api.post(`/admin/payments/${id}/reinstate`, { reason }),
    onSettled: changed,
  });
}

/**
 * GET /admin/complaints (refunds): unresolved first, longest waiting at the top. Params: status (open | farmer_responded |
 * resolved), order_id, page, limit. Item: the complaint (id, order_id, order_number, type, description, affected_quantity,
 * unit_code, status, resolution, resolution_reason, refund_id, resolved_at, created_at, updated_at) plus buyer_id,
 * farmer_id, buyer_name, farmer_name, resolved_by.
 */
export function useAdminComplaints(params) {
  return useQuery({
    queryKey: adminComplaintKeys.list(params),
    queryFn: () => api.get('/admin/complaints', { params }),
    placeholderData: keepPreviousData,
  });
}

/**
 * POST /admin/complaints/:id/resolve. Body { outcome (rejected | adjustment | partial_refund | full_refund), reason,
 * amount (adjustment and partial_refund only), affects_product_value (partial_refund only) }.
 * Answers { complaint, refunds, settlement }. 409 COMPLAINT_ALREADY_RESOLVED and the amount errors are shown as sent.
 */
export function useResolveComplaint() {
  const changed = useMoneyChanged();
  return useMutation({
    mutationFn: ({ id, ...body }) => api.post(`/admin/complaints/${id}/resolve`, body),
    onSettled: changed,
  });
}
