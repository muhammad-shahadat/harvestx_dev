import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { isApiError } from '@/lib/errors';

export const payoutKeys = {
  all: ['payouts'],
  settlement: (orderId) => ['payouts', 'settlement', orderId],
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
