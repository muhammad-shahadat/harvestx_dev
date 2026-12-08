import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const listingKeys = {
  all: ['listings'],
  mine: (page) => ['listings', 'mine', page],
  detail: (id) => ['listings', 'detail', id],
  stock: (id) => ['listings', 'stock', id],
};

/**
 * GET /farmers/me/listings (paging only: page, limit). Item: { id, status, crop_id, crop_name_bn/en, variety,
 * revision_status, unit_id, unit_code, available_quantity, min_purchase_quantity, availability_date, asking_price
 * (null = not set yet), farmer_grade, out_of_stock, created_at, updated_at }. No photo, no unit name.
 * Returns { items, pagination }.
 */
export function useMyListings(page) {
  return useQuery({
    queryKey: listingKeys.mine(page),
    queryFn: () => api.get('/farmers/me/listings', { params: { page } }),
    placeholderData: keepPreviousData,
  });
}

/**
 * GET /farmers/me/listings/:id. Listing fields: id, status, unit_id, unit_code, unit_name_bn/en, available_quantity,
 * min_purchase_quantity, availability_date, asking_price, farmer_grade, out_of_stock, admin_note, live_revision_id,
 * pending_revision_id, published_at, created_at, updated_at, plus `live_revision` and `latest_revision`
 * (null when the live one is also the newest). A revision has: id, revision_no, status, crop_*, variety,
 * description, district_*, upazila_*, pickup_area, submitted_at, reviewed_at, review_reason,
 * ai_check_summary ('ok' | 'flagged' | 'check_failed' | null), packaging [{ packaging_type, weight_kg }], and
 * photos [{ id, position, url, width, height, ai_result, ai_checked_at, ai_crop_name_checked, ai_check_automated,
 * farmer_sent_to_review, admin_image_decision }].
 */
export function useMyListing(id) {
  return useQuery({ queryKey: listingKeys.detail(id), queryFn: () => api.get(`/farmers/me/listings/${id}`) });
}

/** GET /listings/:id/stock-movements (cursor list, newest first). Item: { id, delta (signed text), reason, order_id, created_at }. */
export function useStockMovements(id) {
  return useInfiniteQuery({
    queryKey: listingKeys.stock(id),
    queryFn: ({ pageParam }) => api.get(`/listings/${id}/stock-movements`, { params: { limit: 20, cursor: pageParam } }),
    initialPageParam: undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
}

function useAfterChange() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: listingKeys.all });
    queryClient.invalidateQueries({ queryKey: ['dashboards', 'farmer'] });
    queryClient.invalidateQueries({ queryKey: ['browse'] });
  };
}

function useStateChange(action) {
  const afterChange = useAfterChange();
  // A 409 means the listing is in another state than the screen thought: show the real one.
  return useMutation({
    mutationFn: (id) => api.post(`/listings/${id}/${action}`),
    onSettled: afterChange,
  });
}

/** POST /listings/:id/pause (live -> paused). 409 INVALID_LISTING_STATE otherwise. */
export const usePauseListing = () => useStateChange('pause');
/** POST /listings/:id/resume (paused -> live). Active farmer only. */
export const useResumeListing = () => useStateChange('resume');
/** POST /listings/:id/archive (any open listing -> archived; open orders are not touched). */
export const useArchiveListing = () => useStateChange('archive');

/**
 * POST /listings/:id/stock-adjustments. Body { delta } is a signed decimal string ("-5", "12.5"), at most 3
 * decimals, never zero. `reason` is sent with it, but the server does not read or store it yet.
 * -> 201 { movement, available_quantity, out_of_stock }. 409 INSUFFICIENT_STOCK, STOCK_LIMIT_EXCEEDED, LISTING_NOT_EDITABLE.
 */
export function useAdjustStock() {
  const afterChange = useAfterChange();
  return useMutation({
    mutationFn: ({ id, delta, reason }) => api.post(`/listings/${id}/stock-adjustments`, { delta, reason }),
    onSettled: afterChange,
  });
}
