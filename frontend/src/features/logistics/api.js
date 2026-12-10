import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, uploadFile } from '@/lib/api';
import { isApiError } from '@/lib/errors';
import { orderKeys } from '@/features/orders/api';
import { adminOrderKeys } from '@/features/admin/moneyApi';
import { fulfilmentKeys } from '@/features/fulfilment/api';

export const logisticsKeys = {
  all: ['logistics'],
  orders: (params) => ['logistics', 'orders', params],
  contacts: (id) => ['logistics', 'contacts', id],
  preparation: (id) => ['logistics', 'preparation', id],
  pools: (params) => ['logistics', 'pools', params],
  partners: (params) => ['logistics', 'partners', params],
  runs: (params) => ['logistics', 'runs', params],
  run: (id) => ['logistics', 'run', id],
  shipments: (params) => ['logistics', 'shipments', params],
  shipment: (id) => ['logistics', 'shipment', id],
};

/** The Delivery list pages refresh themselves this often (the dashboard too). */
export const REFRESH_MS = 60_000;

/**
 * GET /dashboards/logistics. Sections: awaiting_delivery_plan and awaiting_assignment ({ count, items: logistics orders }),
 * delivery_exceptions ({ count, items: [{ id, order_id, order_number, status, run_id, run_date, run_status,
 * failed_attempts, updated_at }] }), pickups ({ run_counts: { [run_status]: n }, count, items (same shape) }), shipments
 * ({ counts: { [shipment_status]: n } }), threshold_notices ({ unread_count, items: notifications }). The counts are by
 * status, not by date, so there is no "runs today". Refetches every 60 s while the page is open.
 */
export function useLogisticsDashboard() {
  return useQuery({
    queryKey: ['dashboards', 'logistics'],
    queryFn: () => api.get('/dashboards/logistics'),
    refetchInterval: REFRESH_MS,
  });
}

/** What a logistics step changes: these screens, the order pages, the dashboards and the bell. */
function useLogisticsChanged() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: logisticsKeys.all }),
      queryClient.invalidateQueries({ queryKey: ['dashboards'] }),
      queryClient.invalidateQueries({ queryKey: ['notifications'] }),
      queryClient.invalidateQueries({ queryKey: orderKeys.all }),
      queryClient.invalidateQueries({ queryKey: adminOrderKeys.all }),
      queryClient.invalidateQueries({ queryKey: fulfilmentKeys.all }),
    ]);
}

// --- Orders ----------------------------------------------------------------------------------------------------------

/**
 * GET /logistics/orders. Params: `stage` (awaiting_plan | awaiting_assignment, default awaiting_plan), page, limit. Item: { id,
 * order_number, order_status, payment_status, delivery_status, aggregation_deadline_at, payment_deadline_at, confirmed_at,
 * paid_at, created_at, snapshot_version, crop_id, crop_name_bn, crop_name_en, unit_code, quantity, quantity_kg, subtotal,
 * platform_charge, delivery_charge, discount, total_payable, requested_delivery_date, origin { district_*, upazila_* },
 * destination (the buyer's address: place names, address_line, ...), route { id, base_fee, is_active } | null (the fee guide),
 * delivery_plan { delivery_charge, pickup_window_*, delivery_window_*, set_by, set_at } | null, pickup_preparation
 * { pickup_location, pickup_window_*, package_count, ready_at } | null }. Refetches every 60 s.
 */
export function useLogisticsOrders(params) {
  return useQuery({
    queryKey: logisticsKeys.orders(params),
    queryFn: () => api.get('/logistics/orders', { params }),
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
  });
}

/**
 * PUT /logistics/orders/:id/delivery-plan. Body: { delivery_charge (money text), pickup_window_start, pickup_window_end,
 * delivery_window_start, delivery_window_end (UTC ISO) }. Returns the order row. The total is the server's. Errors: 404
 * ORDER_NOT_FOUND, 409 (the order is not in a state that takes a plan), 422 VALIDATION_FAILED.
 */
export function useSetDeliveryPlan() {
  const changed = useLogisticsChanged();
  return useMutation({
    mutationFn: ({ id, body }) => api.put(`/logistics/orders/${id}/delivery-plan`, body),
    onSettled: changed,
  });
}

/**
 * GET /logistics/orders/:id/contacts (staff only): { order_id, order_number, order_status, delivery_status, buyer { id,
 * full_name, mobile_number, business_name, contact_person, business_mobile }, farmer { id, full_name, mobile_number },
 * delivery_address, pickup_location, pickup_window_start, pickup_window_end }. Phone numbers are not kept: `gcTime: 0`.
 */
export function useOrderContacts(id, enabled = true) {
  return useQuery({
    queryKey: logisticsKeys.contacts(id),
    queryFn: () => api.get(`/logistics/orders/${id}/contacts`),
    enabled: Boolean(id && enabled),
    gcTime: 0,
  });
}

/**
 * GET /orders/:id/pickup-preparation for operations staff: { order_id, pickup_location, pickup_window_start,
 * pickup_window_end, packaging_details, package_count, ready_at, ... }. 404 PICKUP_PREPARATION_NOT_FOUND until the farmer
 * has saved one: that is `null` here, not an error.
 */
export function useStaffPickupPreparation(id, enabled = true) {
  return useQuery({
    queryKey: logisticsKeys.preparation(id),
    queryFn: async () => {
      try {
        return await api.get(`/orders/${id}/pickup-preparation`);
      } catch (err) {
        if (isApiError(err) && err.status === 404 && err.code === 'PICKUP_PREPARATION_NOT_FOUND')
          return null;
        throw err;
      }
    },
    enabled: Boolean(id && enabled),
  });
}

// --- Pools -----------------------------------------------------------------------------------------------------------

/**
 * GET /logistics/aggregation-pools. Params: `status` (collecting | reached | closed), district_id, crop_id, page, limit.
 * Item: { id, district_id, district_name_*, crop_id, crop_name_*, status, total_kg, threshold_kg, opened_at, deadline_at,
 * reached_at, closed_at, closed_by, updated_at, waiting_order_count, confirmed_order_count, released_kg }. Kg values are
 * strings. "Reduced": a reached pool whose `released_kg` is above zero (orders left it after the threshold was met).
 */
export function usePools(params) {
  return useQuery({
    queryKey: logisticsKeys.pools(params),
    queryFn: () => api.get('/logistics/aggregation-pools', { params }),
    placeholderData: keepPreviousData,
  });
}

/** POST /logistics/aggregation-pools/:id/close. Body: { reason? }. Errors: 404 POOL_NOT_FOUND, 409 POOL_ALREADY_CLOSED, POOL_NOT_REACHED. */
export function useClosePool() {
  const changed = useLogisticsChanged();
  return useMutation({
    mutationFn: ({ id, reason }) =>
      api.post(`/logistics/aggregation-pools/${id}/close`, reason ? { reason } : {}),
    onSettled: changed,
  });
}

// --- Partners --------------------------------------------------------------------------------------------------------

/**
 * GET /logistics/delivery-partners. Params: `is_active` (true | false), page, limit. Item: { id, name, contact_phone,
 * vehicle_type, vehicle_reg, notes, is_active, created_by, created_at, updated_at }.
 */
export function usePartners(params) {
  return useQuery({
    queryKey: logisticsKeys.partners(params),
    queryFn: () => api.get('/logistics/delivery-partners', { params }),
    placeholderData: keepPreviousData,
  });
}

/** POST /logistics/delivery-partners. Body: { name, contact_phone, vehicle_type?, vehicle_reg?, notes? }. 201 returns the partner. */
export function useCreatePartner() {
  const changed = useLogisticsChanged();
  return useMutation({
    mutationFn: (body) => api.post('/logistics/delivery-partners', body),
    onSettled: changed,
  });
}

/** PATCH /logistics/delivery-partners/:id. Body: the changed fields (also `is_active`). Errors: 404 DELIVERY_PARTNER_NOT_FOUND. */
export function useUpdatePartner() {
  const changed = useLogisticsChanged();
  return useMutation({
    mutationFn: ({ id, body }) => api.patch(`/logistics/delivery-partners/${id}`, body),
    onSettled: changed,
  });
}

// --- Runs ------------------------------------------------------------------------------------------------------------

/**
 * GET /logistics/delivery-runs. Params: `status` (planned | dispatched | completed | cancelled), `run_date` (YYYY-MM-DD),
 * `partner_id`, district_id, page, limit. Item: { id, partner_id, partner_name, partner_contact_phone, partner_vehicle_type,
 * vehicle_reg, run_date, district_id, district_name_*, status, created_at, updated_at, shipment_count }. Refetches every 60 s.
 */
export function useRuns(params) {
  return useQuery({
    queryKey: logisticsKeys.runs(params),
    queryFn: () => api.get('/logistics/delivery-runs', { params }),
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
  });
}

/**
 * GET /logistics/delivery-runs/:id: the run row plus `shipments` [{ id, order_id, order_number, status, failed_attempts,
 * scheduled_at, delivered_at, order_status, payment_status, delivery_status, crop_name_*, unit_code, quantity, destination,
 * pickup_location, package_count, ready_at, pickup_window_*, delivery_window_* }]. No phone numbers.
 */
export function useRun(id) {
  return useQuery({
    queryKey: logisticsKeys.run(id),
    queryFn: () => api.get(`/logistics/delivery-runs/${id}`),
    enabled: Boolean(id),
    refetchInterval: REFRESH_MS,
  });
}

/**
 * POST /logistics/delivery-runs. Body: { partner_id, run_date (YYYY-MM-DD, not past), district_id (number), vehicle_reg?,
 * order_ids [1 to 50 paid orders waiting for a run] }. 201 returns the run with its shipments. All orders are assigned or none.
 * Errors: 409 DELIVERY_PARTNER_INACTIVE, ORDER_ALREADY_ASSIGNED, order not deliverable; 422 RUN_DATE_PASSED and the like.
 */
export function useCreateRun() {
  const changed = useLogisticsChanged();
  return useMutation({
    mutationFn: (body) => api.post('/logistics/delivery-runs', body),
    onSettled: changed,
  });
}

/** POST /logistics/delivery-runs/:id/shipments. Body: { order_id }. 201 returns the run. Only a planned run takes orders. */
export function useAddRunOrder() {
  const changed = useLogisticsChanged();
  return useMutation({
    mutationFn: ({ id, orderId }) =>
      api.post(`/logistics/delivery-runs/${id}/shipments`, { order_id: orderId }),
    onSettled: changed,
  });
}

const runAction = (action) =>
  function useRunAction() {
    const changed = useLogisticsChanged();
    return useMutation({
      mutationFn: (id) => api.post(`/logistics/delivery-runs/${id}/${action}`),
      onSettled: changed,
    });
  };

/** POST /logistics/delivery-runs/:id/dispatch (no body). Returns the run and `excluded_order_ids` (cancelled orders left out). */
export const useDispatchRun = runAction('dispatch');
/** POST /logistics/delivery-runs/:id/complete (no body). 409 DELIVERY_RUN_HAS_OPEN_SHIPMENTS lists the open ones in `errors`. */
export const useCompleteRun = runAction('complete');
/** POST /logistics/delivery-runs/:id/cancel (no body). Only before pickup: 409 DELIVERY_RUN_PICKED_UP afterwards. */
export const useCancelRun = runAction('cancel');

// --- Shipments -------------------------------------------------------------------------------------------------------

/**
 * GET /logistics/shipments. Params: `status` (shipment status), `run_id`, `order_status`, page, limit. Item: { id, order_id,
 * order_number, status, failed_attempts, scheduled_at, delivered_at, updated_at, run_id, run_status, run_date, partner_id,
 * partner_name, order_status, payment_status, delivery_status, acceptance_status, inspection_ends_at, crop_name_*, unit_code,
 * quantity, destination }. "Exceptions" is `status=delivery_exception`. Refetches every 60 s.
 */
export function useShipments(params) {
  return useQuery({
    queryKey: logisticsKeys.shipments(params),
    queryFn: () => api.get('/logistics/shipments', { params }),
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
  });
}

/**
 * GET /logistics/shipments/:id: the list item plus `has_confirmation_code`, `events` [{ id, status, reason, notes, recorded_by,
 * occurred_at }] oldest first, `delivery_attempts` [{ id, kind, attempted_at, reason, rescheduled_to, file (signed link or
 * null), ... }], `pickup_record` ({ picked_up_at, package_count, actual_quantity, actual_kg, operator_grade,
 * farmer_acknowledged, evidence [{ file, ... }] } | null) and `receipt_proofs` [{ id, method, recorded_at, file }].
 * Evidence links are short-lived and opened on click only.
 */
export function useShipment(id) {
  return useQuery({
    queryKey: logisticsKeys.shipment(id),
    queryFn: () => api.get(`/logistics/shipments/${id}`),
    enabled: Boolean(id),
    refetchInterval: REFRESH_MS,
  });
}

/**
 * POST /logistics/shipments/:id/pickup-record, multipart: actual_quantity, package_count, operator_grade (A | B | C),
 * farmer_acknowledged (true | false), notes?, up to 3 `evidence` photos. A photo or the acknowledgement is required (422
 * HANDOVER_EVIDENCE_REQUIRED). 201 returns { pickup_record, quantity_adjustment, shipment }. Call with `{ id, formData, onProgress }`.
 */
export function useRecordPickup() {
  const changed = useLogisticsChanged();
  return useMutation({
    mutationFn: ({ id, formData, onProgress }) =>
      uploadFile(`/logistics/shipments/${id}/pickup-record`, formData, { onProgress }),
    onSettled: changed,
  });
}

/**
 * POST /logistics/shipments/:id/status-updates. Body: { status: in_transit | delivered | delivery_attempted |
 * delivery_exception, reason?, notes?, rescheduled_to? }. `delivered` needs a proof first (409 RECEIPT_PROOF_REQUIRED).
 */
export function useUpdateShipmentStatus() {
  const changed = useLogisticsChanged();
  return useMutation({
    mutationFn: ({ id, body }) => api.post(`/logistics/shipments/${id}/status-updates`, body),
    onSettled: changed,
  });
}

/**
 * POST /logistics/shipments/:id/failed-attempts, multipart: kind (pickup | delivery), reason, rescheduled_to? (UTC ISO; needed
 * unless this attempt is the order's last), one optional `evidence` photo. 201 returns { attempt, shipment, reason_masked }.
 */
export function useRecordFailedAttempt() {
  const changed = useLogisticsChanged();
  return useMutation({
    mutationFn: ({ id, formData, onProgress }) =>
      uploadFile(`/logistics/shipments/${id}/failed-attempts`, formData, { onProgress }),
    onSettled: changed,
  });
}

/**
 * POST /logistics/shipments/:id/receipt-proofs, multipart: method (confirmation_code | photo | signature), code (six digits,
 * the one in the buyer's account) or one `proof` picture. 201 returns the proof. Errors: 422 INVALID_CONFIRMATION_CODE.
 */
export function useRecordReceiptProof() {
  const changed = useLogisticsChanged();
  return useMutation({
    mutationFn: ({ id, formData, onProgress }) =>
      uploadFile(`/logistics/shipments/${id}/receipt-proofs`, formData, { onProgress }),
    onSettled: changed,
  });
}

/**
 * POST /logistics/shipments/:id/resolve-exception (administrators only). Body: { resolution: reschedule | cancel, reason,
 * notes?, rescheduled_to (reschedule), refund_amount (cancel, money text, "0" for none), affects_product_value? (cancel) }.
 */
export function useResolveException() {
  const changed = useLogisticsChanged();
  return useMutation({
    mutationFn: ({ id, body }) => api.post(`/logistics/shipments/${id}/resolve-exception`, body),
    onSettled: changed,
  });
}
