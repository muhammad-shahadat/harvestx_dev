import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { isApiError } from '@/lib/errors';
import { orderKeys } from '@/features/orders/api';

export const fulfilmentKeys = {
  all: ['fulfilment'],
  preparation: (id) => ['fulfilment', 'preparation', id],
  shipment: (id) => ['fulfilment', 'shipment', id],
};

/**
 * GET /orders/:id/pickup-preparation (the order's farmer only) -> { order_id, pickup_location, pickup_window_start,
 * pickup_window_end, packaging_details, package_count, ready_at, created_at, updated_at }. The server answers 404
 * PICKUP_PREPARATION_NOT_FOUND until the farmer has saved one; that is not an error here, it gives `null`. Any other
 * 404 (the order itself) still fails.
 */
export function usePickupPreparation(id, enabled = true) {
  return useQuery({
    queryKey: fulfilmentKeys.preparation(id),
    queryFn: async () => {
      try {
        return await api.get(`/orders/${id}/pickup-preparation`);
      } catch (err) {
        if (isApiError(err) && err.status === 404 && err.code === 'PICKUP_PREPARATION_NOT_FOUND') return null;
        throw err;
      }
    },
    enabled: Boolean(id && enabled),
  });
}

/**
 * GET /orders/:id/shipment (either party) -> { order_id, order_number, my_role, order_status, delivery_status,
 * acceptance_status, inspection_ends_at, schedule: { pickup_window_start, pickup_window_end } (farmer) or
 * { delivery_window_start, delivery_window_end } (buyer) | null, shipment: { id, status, failed_attempts,
 * scheduled_at, delivered_at } | null, events: [{ id, status, reason, occurred_at }] oldest first }.
 * No partner, operator or other-party contact is in it.
 */
export function useOrderShipment(id, enabled = true) {
  return useQuery({
    queryKey: fulfilmentKeys.shipment(id),
    queryFn: () => api.get(`/orders/${id}/shipment`),
    enabled: Boolean(id && enabled),
  });
}

/** What changes with the pickup: the order (its delivery status), the shipment, the dashboards and the bell. */
function usePickupChanged() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: fulfilmentKeys.all });
    queryClient.invalidateQueries({ queryKey: orderKeys.all });
    queryClient.invalidateQueries({ queryKey: ['dashboards'] });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };
}

/**
 * PUT /orders/:id/pickup-preparation. Body: { pickup_location, pickup_window_start, pickup_window_end (UTC ISO),
 * packaging_details, package_count }. Saving again replaces the details. Errors: 404 ORDER_NOT_FOUND, 409
 * ORDER_NOT_PREPARABLE, 409 ALREADY_PICKED_UP, 422 VALIDATION_FAILED.
 */
export function useSavePickupPreparation() {
  const changed = usePickupChanged();
  return useMutation({
    mutationFn: ({ id, body }) => api.put(`/orders/${id}/pickup-preparation`, body),
    onSettled: changed,
  });
}

/**
 * POST /orders/:id/ready-for-pickup (no body; paid orders only). Errors: 409 ORDER_NOT_PAID, ORDER_CANCELLED,
 * ORDER_CANCELLATION_PENDING, ORDER_NOT_DELIVERABLE, ALREADY_READY, PICKUP_PREPARATION_MISSING, ALREADY_PICKED_UP.
 */
export function useMarkReadyForPickup() {
  const changed = usePickupChanged();
  return useMutation({
    mutationFn: (id) => api.post(`/orders/${id}/ready-for-pickup`),
    onSettled: changed,
  });
}

/**
 * What changes with a delivery step of the buyer: the order, its payments, the pickup record and shipment, the
 * dashboards and the bell. The promise is returned so a mutation can wait for the fresh order before the screen moves on.
 */
function useDeliveryStepChanged() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: fulfilmentKeys.all }),
      queryClient.invalidateQueries({ queryKey: orderKeys.all }),
      queryClient.invalidateQueries({ queryKey: ['dashboards'] }),
      queryClient.invalidateQueries({ queryKey: ['notifications'] }),
    ]);
}

/**
 * POST /quantity-adjustments/:id/approve (the order's buyer; anyone else gets 404). No body. Returns
 * { quantity_adjustment, snapshot_version, amount_due }: the order now covers the collected quantity and the buyer pays
 * the difference before it ships. Errors: 409 QUANTITY_ADJUSTMENT_DECIDED, QUANTITY_ADJUSTMENT_NOT_DECIDABLE,
 * SHIPMENT_ALREADY_LEFT, ORDER_TOTAL_TOO_LARGE. Resolves after the order was read again.
 */
export function useApproveExcess() {
  const changed = useDeliveryStepChanged();
  return useMutation({
    mutationFn: (adjustmentId) => api.post(`/quantity-adjustments/${adjustmentId}/approve`),
    onSettled: changed,
  });
}

/** POST /quantity-adjustments/:id/decline (the order's buyer). No body. Only the ordered quantity ships. Same 409 codes except SHIPMENT_ALREADY_LEFT. */
export function useDeclineExcess() {
  const changed = useDeliveryStepChanged();
  return useMutation({
    mutationFn: (adjustmentId) => api.post(`/quantity-adjustments/${adjustmentId}/decline`),
    onSettled: changed,
  });
}

/**
 * POST /orders/:id/receipt-code (the order's buyer). No body. 201 returns { order_id, shipment_id, code } with a six
 * digit code; the server keeps only a hash, so the code is shown once and a new one replaces the old. Errors: 409
 * NO_SHIPMENT, ALREADY_DELIVERED, 429 RATE_LIMITED. Nothing is cached: the caller holds the answer and drops it.
 */
export function useIssueReceiptCode() {
  return useMutation({
    mutationFn: (orderId) => api.post(`/orders/${orderId}/receipt-code`),
    gcTime: 0,
  });
}

/**
 * POST /orders/:id/accept-delivery (the order's buyer, inside the inspection period). No body. Returns the order, now
 * completed. Errors: 409 DELIVERY_ALREADY_ACCEPTED, COMPLAINT_ALREADY_RAISED, DELIVERY_NOT_AWAITING_ACCEPTANCE,
 * INSPECTION_PERIOD_ENDED.
 */
export function useAcceptDelivery() {
  const changed = useDeliveryStepChanged();
  return useMutation({
    mutationFn: (orderId) => api.post(`/orders/${orderId}/accept-delivery`),
    onSettled: changed,
  });
}
