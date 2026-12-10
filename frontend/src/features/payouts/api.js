import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { isApiError } from '@/lib/errors';

export const payoutKeys = {
  all: ['payouts'],
  settlement: (orderId) => ['payouts', 'settlement', orderId],
  method: ['payouts', 'method'],
  mine: (page) => ['payouts', 'mine', page],
};

/**
 * GET /orders/:id/settlement (the order's farmer only; anyone else gets 404). The farmer's statement of the order, all of
 * it computed by the server: { id, order_id, order_number, version, quantity_basis: accepted | actual, quantity,
 * unit_price, product_value, commission_rate (text like "0.0500"), commission_amount, refunds_deducted,
 * adjustments_deducted, net_payable, eligibility: eligible | held, hold_reason (open_complaint | refund_pending | null),
 * computed_at, paid_total, in_progress_total, outstanding, payouts: [{ id, settlement_id, settlement_version, order_id,
 * order_number, amount, currency, status, channel, reference, paid_on, attempt_no, retry_of_id, reason, created_at,
 * updated_at }] oldest first }. The statement is written when the delivery is accepted or its complaint resolved; until
 * then the server answers 404 SETTLEMENT_NOT_FOUND, which is not an error here: it gives `null`.
 */
export function useOrderSettlement(orderId, enabled = true) {
  return useQuery({
    queryKey: payoutKeys.settlement(orderId),
    queryFn: async () => {
      try {
        return await api.get(`/orders/${orderId}/settlement`);
      } catch (err) {
        if (isApiError(err) && err.status === 404 && err.code === 'SETTLEMENT_NOT_FOUND') return null;
        throw err;
      }
    },
    enabled: Boolean(orderId && enabled),
  });
}

/**
 * GET /farmers/me/payout-method. -> { id, farmer_id, kind: mfs | bank, provider, account_name, account_last4, branch,
 * routing_number, status: pending_verification | verified | rejected, verified_at, created_at, updated_at } (the full
 * account number never comes back). 404 PAYOUT_METHOD_NOT_FOUND means none was submitted yet: gives `null`.
 * 403 FORBIDDEN: not a farmer and nothing owed.
 */
export function usePayoutMethod() {
  return useQuery({
    queryKey: payoutKeys.method,
    queryFn: async () => {
      try {
        return await api.get('/farmers/me/payout-method');
      } catch (err) {
        if (isApiError(err) && err.status === 404 && err.code === 'PAYOUT_METHOD_NOT_FOUND') return null;
        throw err;
      }
    },
  });
}

/**
 * POST /farmers/me/payout-method. Body { kind, provider, account_name, account_number, branch?, routing_number? }
 * (routing number for bank only). 201 with the new method (pending_verification); the old one is replaced.
 * The body holds the account number: it is never cached or logged here.
 */
export function useSubmitPayoutMethod() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body) => api.post('/farmers/me/payout-method', body),
    onSettled: () => queryClient.invalidateQueries({ queryKey: payoutKeys.method }),
  });
}

/**
 * GET /farmers/me/payouts (paging only). Item: { id, settlement_id, settlement_version, order_id, order_number, amount,
 * currency, status, channel, reference, paid_on, attempt_no, retry_of_id, reason, created_at, updated_at }, newest first.
 * Returns { items, pagination }.
 */
export function useMyPayouts(page) {
  return useQuery({
    queryKey: payoutKeys.mine(page),
    queryFn: () => api.get('/farmers/me/payouts', { params: { page } }),
    placeholderData: keepPreviousData,
  });
}
