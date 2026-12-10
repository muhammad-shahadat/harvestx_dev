import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { orderKeys } from '@/features/orders/api';

export const checkoutKeys = {
  payments: (orderId) => ['checkout', 'payments', orderId],
};

/** What changes once a payment moves: the order, its lists, the dashboards and notifications. Never patched by hand. */
function usePaymentChanged() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: orderKeys.all });
    queryClient.invalidateQueries({ queryKey: ['checkout'] });
    queryClient.invalidateQueries({ queryKey: ['dashboards'] });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };
}

/**
 * POST /orders/:id/payments (the order's buyer). Body: { snapshot_version, policy_versions: { cancellation, adjustment } }.
 * No amount is ever sent: the server pays the amount of the snapshot. 201 (new attempt) and 200 (an open attempt is
 * resumed) both return { payment, redirect_url, resumed }. Errors: 409 PAYMENT_IN_PROGRESS, 409 POLICY_VERSION_MISMATCH,
 * 503 PAYMENT_GATEWAY_UNAVAILABLE, 503 PAYMENT_GATEWAY_OFF.
 */
export function useStartPayment() {
  const changed = usePaymentChanged();
  return useMutation({
    mutationFn: ({ orderId, snapshotVersion, policyVersions }) =>
      api.post(`/orders/${orderId}/payments`, {
        snapshot_version: snapshotVersion,
        policy_versions: policyVersions,
      }),
    onSettled: changed,
  });
}

/**
 * GET /orders/:id/payments (the order's buyer), newest attempt first, paged. Item: { id, order_id, attempt_no, gateway,
 * merchant_ref, provider_txn_id, amount, currency, status, is_late, late_resolution, initiated_at, verified_at, updated_at }.
 */
export function useOrderPayments(orderId, enabled = true) {
  return useQuery({
    queryKey: checkoutKeys.payments(orderId),
    queryFn: () => api.get(`/orders/${orderId}/payments`),
    enabled: Boolean(orderId && enabled),
  });
}

/**
 * POST /payments/:id/verify (the buyer back from the gateway). Returns { outcome, payment, order: { id, order_number,
 * order_status, payment_status }, redirect_url }. `outcome`: applied, duplicate, pending, closed, late, ignored;
 * a refused one is 409 PAYMENT_MISMATCH.
 */
export function useVerifyPayment() {
  const changed = usePaymentChanged();
  return useMutation({
    mutationFn: (paymentId) => api.post(`/payments/${paymentId}/verify`),
    onSettled: changed,
  });
}

/**
 * POST /fake-gateway/sessions/:merchant_ref/complete. Body: { outcome: 'success' | 'cancelled' } (the server also
 * accepts 'failure'; the page never sends it). Returns { merchant_ref, status, provider_txn_id, changed, webhook }.
 */
export function useCompleteGatewaySession() {
  return useMutation({
    mutationFn: ({ merchantRef, outcome }) =>
      api.post(`/fake-gateway/sessions/${encodeURIComponent(merchantRef)}/complete`, { outcome }),
  });
}
