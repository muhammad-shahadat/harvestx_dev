import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, downloadBlob } from '@/lib/api';
import { payoutKeys } from '@/features/payouts/api';
import { supportKeys } from '@/features/support/api';

export const payoutMethodKeys = {
  all: ['admin', 'payoutMethods'],
  list: (params) => ['admin', 'payoutMethods', 'list', params],
};
export const settlementKeys = {
  all: ['admin', 'settlements'],
  list: (params) => ['admin', 'settlements', 'list', params],
  detail: (orderId) => ['admin', 'settlements', 'detail', orderId],
};
export const adminPayoutKeys = {
  all: ['admin', 'payouts'],
  list: (params) => ['admin', 'payouts', 'list', params],
};
export const reconciliationKeys = {
  all: ['admin', 'reconciliation'],
  list: (params) => ['admin', 'reconciliation', 'list', params],
};
export const reportExportKeys = {
  all: ['admin', 'reportsExport'],
  rows: (name, from, to) => ['admin', 'reportsExport', name, from, to],
};
export const adminSupportKeys = {
  all: ['support', 'admin'],
  list: (params) => ['support', 'admin', 'list', params],
};

/**
 * GET /admin/payout-methods (payouts), oldest first. Params: status (pending_verification (default) | verified | rejected |
 * superseded), page, limit. Item: { id, farmer_id, kind: mfs | bank, provider, account_name, account_last4, branch,
 * routing_number, status, verified_at, created_at, updated_at, farmer_name, farmer_account_status }. Never the full number.
 */
export function usePayoutMethods(params) {
  return useQuery({
    queryKey: payoutMethodKeys.list(params),
    queryFn: () => api.get('/admin/payout-methods', { params }),
    placeholderData: keepPreviousData,
  });
}

function useMethodChanged() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: payoutMethodKeys.all });
}

/** POST /admin/payout-methods/:id/verify. Body { reason? }. */
export function useVerifyPayoutMethod() {
  const changed = useMethodChanged();
  return useMutation({
    mutationFn: ({ id, reason }) => api.post(`/admin/payout-methods/${id}/verify`, reason ? { reason } : {}),
    onSettled: changed,
  });
}

/** POST /admin/payout-methods/:id/reject. Body { reason (required) }. */
export function useRejectPayoutMethod() {
  const changed = useMethodChanged();
  return useMutation({
    mutationFn: ({ id, reason }) => api.post(`/admin/payout-methods/${id}/reject`, { reason }),
    onSettled: changed,
  });
}

/**
 * POST /admin/payout-methods/:id/account-number-accesses. Body { reason (required) }. 201 with the method and the FULL
 * `account_number`. This is the only answer that holds it: the mutation result is read by the dialog and put in its own state
 * only; `gcTime: 0` so React Query never keeps it, and `reset()` clears it. Rate limited by the server; the access is audited.
 */
export function useRevealAccountNumber() {
  return useMutation({
    mutationFn: ({ id, reason }) => api.post(`/admin/payout-methods/${id}/account-number-accesses`, { reason }),
    gcTime: 0,
    retry: false,
  });
}

/**
 * GET /admin/settlements (payouts), longest waiting first. Params: status (eligible | held | due), page, limit. Item: the
 * statement ({ id, order_id, order_number, version, quantity_basis, quantity, unit_price, product_value, commission_rate,
 * commission_amount, refunds_deducted, adjustments_deducted, net_payable, eligibility, hold_reason, computed_at, paid_total,
 * in_progress_total, outstanding }) plus farmer_id and payout_method_status (the farmer's method, or null).
 */
export function useSettlements(params) {
  return useQuery({
    queryKey: settlementKeys.list(params),
    queryFn: () => api.get('/admin/settlements', { params }),
    placeholderData: keepPreviousData,
  });
}

/** GET /orders/:id/settlement as staff: the statement plus `farmer_id` and `payouts[]` (oldest first). Read when the breakdown opens. */
export function useStaffSettlement(orderId, enabled = true) {
  return useQuery({
    queryKey: settlementKeys.detail(orderId),
    queryFn: () => api.get(`/orders/${orderId}/settlement`),
    enabled: Boolean(orderId && enabled),
  });
}

/**
 * GET /admin/payouts (payouts), newest first. Params: status (pending | processing | paid | failed | reversed), order_id,
 * farmer_id, page, limit. Item: { id, settlement_id, order_id, farmer_id, payout_method_id, amount, currency, status, channel,
 * reference, paid_on, attempt_no, retry_of_id, reason, recorded_by, created_at, updated_at } (no order number here).
 */
export function useAdminPayouts(params) {
  return useQuery({
    queryKey: adminPayoutKeys.list(params),
    queryFn: () => api.get('/admin/payouts', { params }),
    placeholderData: keepPreviousData,
  });
}

/** What a payout step changes: staff payout lists, settlements, the farmer's own payout views, dashboards. */
function usePayoutChanged() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: adminPayoutKeys.all }),
      queryClient.invalidateQueries({ queryKey: settlementKeys.all }),
      queryClient.invalidateQueries({ queryKey: payoutKeys.all }),
      queryClient.invalidateQueries({ queryKey: ['dashboards'] }),
    ]);
}

/**
 * POST /admin/payouts. Body { settlement_id, amount (money text), retry_of_id?, reason? } (reason only with retry_of_id, and
 * then required). 201 with the payout. 422 PAYOUT_ABOVE_NET_PAYABLE (field amount) says how much is left.
 */
export function useCreatePayout() {
  const changed = usePayoutChanged();
  return useMutation({ mutationFn: (body) => api.post('/admin/payouts', body), onSettled: changed });
}

/** POST /admin/payouts/:id/start-processing. */
export function useStartPayout() {
  const changed = usePayoutChanged();
  return useMutation({ mutationFn: (id) => api.post(`/admin/payouts/${id}/start-processing`), onSettled: changed });
}

/** POST /admin/payouts/:id/mark-paid. Body { reference, paid_on (YYYY-MM-DD, not after today) }. */
export function useMarkPayoutPaid() {
  const changed = usePayoutChanged();
  return useMutation({
    mutationFn: ({ id, ...body }) => api.post(`/admin/payouts/${id}/mark-paid`, body),
    onSettled: changed,
  });
}

/** POST /admin/payouts/:id/mark-failed. Body { reason }. */
export function useMarkPayoutFailed() {
  const changed = usePayoutChanged();
  return useMutation({
    mutationFn: ({ id, reason }) => api.post(`/admin/payouts/${id}/mark-failed`, { reason }),
    onSettled: changed,
  });
}

/** POST /admin/payouts/:id/reverse. Body { reason }. */
export function useReversePayout() {
  const changed = usePayoutChanged();
  return useMutation({
    mutationFn: ({ id, reason }) => api.post(`/admin/payouts/${id}/reverse`, { reason }),
    onSettled: changed,
  });
}

/**
 * GET /admin/reconciliation-items (reconciliation): open first, oldest at the top. Params: status (open | resolved),
 * record_type (payment | refund | payout), record_id, page, limit. Item: { id, record_type, record_id, provider_ref,
 * system_amount, provider_amount, discrepancy, status, resolution_note, resolved_by, resolved_by_name, resolved_at, created_at,
 * updated_at, record: { order_id, order_number, amount, status, provider_ref } | null }.
 */
export function useReconciliationItems(params) {
  return useQuery({
    queryKey: reconciliationKeys.list(params),
    queryFn: () => api.get('/admin/reconciliation-items', { params }),
    placeholderData: keepPreviousData,
  });
}

function useReconciliationChanged() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: reconciliationKeys.all });
}

/**
 * POST /admin/reconciliation-items. Body { record_type, record_id, provider_ref?, provider_amount?, discrepancy }. The system
 * amount is read by the server from its own record. 404 RECORD_NOT_FOUND when no such record.
 */
export function useCreateReconciliationItem() {
  const changed = useReconciliationChanged();
  return useMutation({ mutationFn: (body) => api.post('/admin/reconciliation-items', body), onSettled: changed });
}

/** POST /admin/reconciliation-items/:id/resolve. Body { resolution_note }. 409 ITEM_ALREADY_RESOLVED. */
export function useResolveReconciliationItem() {
  const changed = useReconciliationChanged();
  return useMutation({
    mutationFn: ({ id, resolution_note }) => api.post(`/admin/reconciliation-items/${id}/resolve`, { resolution_note }),
    onSettled: changed,
  });
}

/** The five reports of /admin/reports-export. */
export const REPORT_NAMES = ['orders', 'payments', 'refunds', 'payouts', 'orders-by-district-crop'];

/**
 * GET /admin/reports-export/:name?from&to (reconciliation): { from, to, items } with every row (up to 50 000, unpaged); 422
 * REPORT_TOO_LARGE past that. Only read when the admin presses "Show report": `enabled` is off until then. The rows hold
 * ids and amounts but no names or contacts.
 */
export function useReportRows(name, from, to, enabled) {
  return useQuery({
    queryKey: reportExportKeys.rows(name, from, to),
    queryFn: () => api.get(`/admin/reports-export/${name}`, { params: { from, to } }),
    enabled: Boolean(enabled && name && from && to),
    gcTime: 0,
    retry: false,
  });
}

/** Same URL with format=csv: the file comes back as a Blob (the page saves it). */
export function downloadReportCsv(name, from, to) {
  return downloadBlob(`/admin/reports-export/${name}`, { from, to, format: 'csv' });
}

/**
 * GET /admin/support-requests (reports), oldest activity first as the server sorts. Params: status, assigned_to, page, limit.
 * Item: { id, subject, status, order_id, order_number, conversation_id, created_at, updated_at, assigned_to, assignee_name,
 * requester: { id, full_name, role, account_status } }.
 */
export function useAdminSupportRequests(params) {
  return useQuery({
    queryKey: adminSupportKeys.list(params),
    queryFn: () => api.get('/admin/support-requests', { params }),
    placeholderData: keepPreviousData,
  });
}

/** PATCH /admin/support-requests/:id. Body { status?, assigned_to? (an admin id, or null to take it off) }. Answers the request with messages. */
export function useUpdateSupportRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }) => api.patch(`/admin/support-requests/${id}`, body),
    onSettled: () => queryClient.invalidateQueries({ queryKey: supportKeys.all }),
  });
}
