import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api, downloadBlob } from '@/lib/api';
import { openBlobInNewTab } from '@/lib/openBlob';

export const orderKeys = {
  all: ['orders'],
  list: (params) => ['orders', 'list', params],
  offerDraft: (id) => ['orders', 'offerDraft', id],
  detail: (id) => ['orders', 'detail', id],
  history: (id) => ['orders', 'history', id],
  policies: (id) => ['orders', 'policies', id],
  aggregation: (id) => ['orders', 'aggregation', id],
  checkout: (id) => ['orders', 'checkout', id],
  pickupRecord: (id) => ['orders', 'pickupRecord', id],
  payments: (id) => ['orders', 'payments', id],
  invoices: (id) => ['orders', 'invoices', id],
  refunds: (id) => ['orders', 'refunds', id],
};

/**
 * GET /orders (own orders, as buyer or farmer). The server takes ONE `status` (an order status) and `page`; nothing
 * else filters it. Item: { id, order_number, my_role: 'buyer' | 'farmer', order_status, payment_status, delivery_status,
 * acceptance_status, payment_deadline_at, change_confirm_deadline_at, aggregation_deadline_at, created_at,
 * counterpart { id, full_name, role, is_verified_farmer, business_name, business_type }, crop_name_bn/en, unit_code,
 * quantity, unit_price, subtotal, requested_delivery_date, snapshot_version } plus, for the buyer only,
 * platform_charge, delivery_charge, discount, total_payable (null until the delivery plan is set), and for the farmer
 * only commission_rate. The farmer's rows have no total.
 */
export function useOrders({ status, page }) {
  const params = { ...(status ? { status } : {}), ...(page > 1 ? { page } : {}) };
  return useQuery({
    queryKey: orderKeys.list(params),
    queryFn: () => api.get('/orders', { params }),
    placeholderData: keepPreviousData,
  });
}

/**
 * GET /demand-offers/:id/order-draft (buyer only). The listing terms (crop_name_*, unit_id, unit_code, unit_name_*,
 * asking_price, available_quantity, min_purchase_quantity, availability_date) plus listing_id, offer_id, the offer
 * { quantity, unit_code, price_per_unit, available_on } and the offer converted to the listing's unit:
 * `quantity`, `proposed_price` (either can be null when the conversion does not fit). Errors: 404 OFFER_NOT_FOUND,
 * 409 OFFER_LISTING_REQUIRED, 409 LISTING_NOT_AVAILABLE.
 */
export function useOfferOrderDraft(id, enabled) {
  return useQuery({
    queryKey: orderKeys.offerDraft(id),
    queryFn: () => api.get(`/demand-offers/${id}/order-draft`),
    enabled: Boolean(enabled && id),
    retry: false,
  });
}

/**
 * POST /orders. Body: { listing_id, quantity, proposed_price?, address_id, requested_delivery_date, note?, and one of
 * conversation_id | offer_id }. The server computes every amount. 201 returns the order (same shape as GET /orders/:id).
 * Errors: 409 POLICIES_NOT_PUBLISHED, 422 ROUTE_NOT_SUPPORTED, 422 QUANTITY_BELOW_MINIMUM, QUANTITY_ABOVE_STOCK,
 * DELIVERY_DATE_TOO_EARLY, PROPOSED_PRICE_REQUIRED, ORDER_TOO_LARGE, 409 LISTING_NOT_AVAILABLE, 403 BUYER_PROFILE_REQUIRED.
 */
export function useCreateOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body) => api.post('/orders', body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: orderKeys.all });
      queryClient.invalidateQueries({ queryKey: ['dashboards'] });
      queryClient.invalidateQueries({ queryKey: ['browse', 'listing'] });
      queryClient.invalidateQueries({ queryKey: ['chats'] });
      queryClient.invalidateQueries({ queryKey: ['demand'] });
    },
  });
}

/**
 * GET /orders/:id (a party only; anyone else gets 404). Fields: id, order_number, my_role, order_status,
 * payment_status, delivery_status, acceptance_status, the deadlines (acceptance, inspection_ends, payment,
 * change_confirm, aggregation), counterpart, snapshot_version, crop_name_*, unit_code, quantity, unit_price, subtotal,
 * requested_delivery_date, buyer_note, delivery_address, delivery_plan (buyer: delivery window; farmer: pickup window;
 * null before the plan), pending_change, policy_versions { cancellation, adjustment, settlement }, refund_total.
 * Buyer only: platform_charge, delivery_charge, discount, total_payable. Farmer only: commission_rate.
 */
export function useOrder(id) {
  return useQuery({
    queryKey: orderKeys.detail(id),
    queryFn: () => api.get(`/orders/${id}`),
    enabled: Boolean(id),
  });
}

/**
 * GET /orders/:id/history, oldest first, cursor list. Item: { id, status_kind, from_value, to_value, actor_type,
 * actor_role (buyer | farmer | staff | null), reason, created_at }.
 */
export function useOrderHistory(id) {
  return useInfiniteQuery({
    queryKey: orderKeys.history(id),
    queryFn: ({ pageParam }) =>
      api.get(`/orders/${id}/history`, { params: pageParam ? { cursor: pageParam } : {} }),
    initialPageParam: null,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled: Boolean(id),
  });
}

/** GET /orders/:id/policies -> { cancellation, adjustment, settlement }, each { version, body_bn, body_en, effective_from } or null. */
export function useOrderPolicies(id, enabled = true) {
  return useQuery({
    queryKey: orderKeys.policies(id),
    queryFn: () => api.get(`/orders/${id}/policies`),
    enabled: Boolean(id && enabled),
  });
}

/**
 * GET /orders/:id/aggregation (buyer only) -> { applies, threshold_kg, total_kg, pool_status, aggregation_deadline_at,
 * shortfall: { deadline_passed, can_choose, answer_by, choice, wait_until } }.
 */
export function useOrderAggregation(id, enabled = true) {
  return useQuery({
    queryKey: orderKeys.aggregation(id),
    queryFn: () => api.get(`/orders/${id}/aggregation`),
    enabled: Boolean(id && enabled),
  });
}

/** GET /orders/:id/checkout (buyer, while awaiting payment) -> { enabled, blocked_reasons, payment_in_progress, ... }. */
export function useOrderCheckout(id, enabled) {
  return useQuery({
    queryKey: orderKeys.checkout(id),
    queryFn: () => api.get(`/orders/${id}/checkout`),
    enabled: Boolean(id && enabled),
  });
}

/** GET /orders/:id/pickup-record -> { pickup_record | null, quantity_adjustment | null } (see API_NOTES.md). */
export function useOrderPickupRecord(id, enabled) {
  return useQuery({
    queryKey: orderKeys.pickupRecord(id),
    queryFn: () => api.get(`/orders/${id}/pickup-record`),
    enabled: Boolean(id && enabled),
  });
}

// A paid order has a handful of attempts, documents and refunds, so one page of the largest size holds them all.
const ALL_ROWS = { limit: 100 };

/**
 * GET /orders/:id/payments (the order's buyer only; anyone else, the farmer too, gets 404). Newest attempt first.
 * Paged payload; item: { id, order_id, attempt_no, gateway, merchant_ref, provider_txn_id, amount, currency,
 * status (initiated | pending | succeeded | failed | cancelled), is_late, late_resolution (reinstated | refund_required |
 * refunded | null), initiated_at, verified_at, updated_at }.
 */
export function useOrderPayments(id, enabled = true) {
  return useQuery({
    queryKey: orderKeys.payments(id),
    queryFn: () => api.get(`/orders/${id}/payments`, { params: ALL_ROWS }),
    enabled: Boolean(id && enabled),
  });
}

/**
 * GET /orders/:id/invoices (the order's buyer only). Newest first. Paged payload; item: { id, order_id, payment_id,
 * kind (invoice | receipt), document_number, amounts { subtotal, delivery_charge, platform_charge, discount,
 * total_payable, paid_before, amount_paid, currency }, issued_at }.
 */
export function useOrderInvoices(id, enabled = true) {
  return useQuery({
    queryKey: orderKeys.invoices(id),
    queryFn: () => api.get(`/orders/${id}/invoices`, { params: ALL_ROWS }),
    enabled: Boolean(id && enabled),
  });
}

/**
 * GET /orders/:id/refunds (the order's buyer only). Newest first. Paged payload; item: { id, order_id, payment_id,
 * amount, currency, reason, category, status (requested | approved | processed | failed), provider_refund_ref,
 * processed_at, failure_reason, created_at, updated_at }.
 */
export function useOrderRefunds(id, enabled = true) {
  return useQuery({
    queryKey: orderKeys.refunds(id),
    queryFn: () => api.get(`/orders/${id}/refunds`, { params: ALL_ROWS }),
    enabled: Boolean(id && enabled),
  });
}

/**
 * GET /invoices/:id/download (the order's buyer only): the printable HTML as a file. It is fetched as a blob and opened
 * in a new tab; the HTML never enters this page. Errors: 404 INVOICE_NOT_FOUND.
 */
export function useOpenInvoice() {
  return useMutation({
    mutationFn: async (invoiceId) => {
      openBlobInNewTab(await downloadBlob(`/invoices/${invoiceId}/download`));
    },
  });
}

/** What changes with an order: its own pages, the lists, the dashboards, stock on the listing. Never patched by hand. */
function useOrderChanged() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: orderKeys.all });
    queryClient.invalidateQueries({ queryKey: ['dashboards'] });
    queryClient.invalidateQueries({ queryKey: ['browse', 'listing'] });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };
}

/**
 * POST /orders/:id/accept (the order's farmer). Body: { policy_versions: { cancellation, adjustment, settlement } },
 * the versions the farmer read (integers). Returns the order. Errors: 422 POLICY_VERSION_MISMATCH, 409 for a status
 * that no longer allows it or stock that is gone.
 */
export function useAcceptOrder() {
  const changed = useOrderChanged();
  return useMutation({
    mutationFn: ({ id, policyVersions }) =>
      api.post(`/orders/${id}/accept`, { policy_versions: policyVersions }),
    onSettled: changed,
  });
}

/** POST /orders/:id/reject (the order's farmer). Body: { reason? }. Returns the order. */
export function useRejectOrder() {
  const changed = useOrderChanged();
  return useMutation({
    mutationFn: ({ id, reason }) => api.post(`/orders/${id}/reject`, reason ? { reason } : {}),
    onSettled: changed,
  });
}

/**
 * POST /orders/:id/cancel (either party, before payment). Body: { reason? }. Returns the order. Errors: 409
 * USE_REJECT (the farmer, order still requested), PAYMENT_IN_PROGRESS, ORDER_ALREADY_PAID, ORDER_NOT_CANCELLABLE.
 */
export function useCancelOrder() {
  const changed = useOrderChanged();
  return useMutation({
    mutationFn: ({ id, reason }) => api.post(`/orders/${id}/cancel`, reason ? { reason } : {}),
    onSettled: changed,
  });
}

/**
 * POST /orders/:id/cancellation-requests (either party, after payment and before delivery). Body: { reason }, required,
 * up to 500 characters; contact details in it are masked and the message says so. 201 returns
 * { cancellation_request, order } with the order now `cancellation_requested`; an administrator decides. Errors: 409
 * CANCELLATION_ALREADY_REQUESTED, PAYMENT_IN_PROGRESS, USE_CANCEL (not paid yet), ORDER_NOT_CANCELLABLE, ORDER_DELIVERED.
 */
export function useRequestCancellation() {
  const changed = useOrderChanged();
  return useMutation({
    mutationFn: ({ id, reason }) => api.post(`/orders/${id}/cancellation-requests`, { reason }),
    onSettled: changed,
  });
}

/**
 * POST /orders/:id/propose-changes (the order's farmer, order still `requested`). Body: { quantity?, unit_price?,
 * delivery_date?, policy_versions: { cancellation, adjustment, settlement } } with at least one of the three terms.
 * Returns the order, now `changes_proposed`. Errors: 422 VALIDATION_FAILED (field errors), 422 NO_CHANGES (same as the
 * current terms), QUANTITY_ABOVE_STOCK, DELIVERY_DATE_TOO_EARLY, POLICY_VERSION_MISMATCH; 409 for a status that no
 * longer allows it.
 */
export function useProposeChanges() {
  const changed = useOrderChanged();
  return useMutation({
    mutationFn: ({ id, body }) => api.post(`/orders/${id}/propose-changes`, body),
    onSettled: changed,
  });
}

/**
 * POST /orders/:id/confirm-changes (the order's buyer). Body: { proposal_id }, the proposal the buyer was shown.
 * Returns the order with the new terms; it moves on to payment or district aggregation. Errors: 409
 * NO_PENDING_CHANGES, CHANGE_PROPOSAL_MISMATCH, CHANGE_PERIOD_ENDED, a stock conflict.
 */
export function useConfirmChanges() {
  const changed = useOrderChanged();
  return useMutation({
    mutationFn: ({ id, proposalId }) =>
      api.post(`/orders/${id}/confirm-changes`, { proposal_id: proposalId }),
    onSettled: changed,
  });
}

/** POST /orders/:id/decline-changes (the order's buyer). Body: { proposal_id, reason? }. Ends the order (cancelled). */
export function useDeclineChanges() {
  const changed = useOrderChanged();
  return useMutation({
    mutationFn: ({ id, proposalId, reason }) =>
      api.post(`/orders/${id}/decline-changes`, {
        proposal_id: proposalId,
        ...(reason ? { reason } : {}),
      }),
    onSettled: changed,
  });
}

/**
 * POST /orders/:id/shortfall-choice (the order's buyer, while `shortfall.can_choose`). Body: { choice: 'wait' | 'cancel' }.
 * No charge either way. Returns the order: `wait` keeps it awaiting aggregation, `cancel` ends it.
 */
export function useShortfallChoice() {
  const changed = useOrderChanged();
  return useMutation({
    mutationFn: ({ id, choice }) => api.post(`/orders/${id}/shortfall-choice`, { choice }),
    onSettled: changed,
  });
}
