import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const orderKeys = {
  all: ['orders'],
  list: (params) => ['orders', 'list', params],
  offerDraft: (id) => ['orders', 'offerDraft', id],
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
