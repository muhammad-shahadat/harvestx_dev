import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, uploadFile } from '@/lib/api';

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

/** GET /listing-upload-rules (farmer only) -> { max_bytes, max_count, allowed_types: ['image/jpeg', ...] }. */
export function useUploadRules() {
  return useQuery({
    queryKey: ['listings', 'uploadRules'],
    queryFn: () => api.get('/listing-upload-rules'),
    staleTime: 10 * 60 * 1000,
  });
}

/**
 * POST /listings -> 201 listing detail plus `masked_fields` (contact details or links the server hid).
 * Every field of the first save is required by the server (crop, unit, place, quantities, date).
 */
export function useCreateListing() {
  const afterChange = useAfterChange();
  return useMutation({ mutationFn: (body) => api.post('/listings', body), onSuccess: afterChange });
}

/** PATCH /listings/:id/content (crop, variety, description, place, packaging). Returns the detail plus `masked_fields`. */
export function useUpdateListingContent() {
  return useMutation({ mutationFn: ({ id, body }) => api.patch(`/listings/${id}/content`, body) });
}

/** PATCH /listings/:id (unit, quantities, date, price, grade). */
export function useUpdateListing() {
  return useMutation({ mutationFn: ({ id, body }) => api.patch(`/listings/${id}`, body) });
}

/**
 * POST /listings/:id/photos (multipart: photo, capture_source, captured_at?, gps_lat?, gps_lng?). One photo a request.
 * Resolves with the saved photo { id, position, url, width, height, ai_result, ai_checked_at, ... }.
 */
export function useUploadListingPhoto() {
  return useMutation({ mutationFn: ({ id, formData, onProgress }) => uploadFile(`/listings/${id}/photos`, formData, { onProgress }) });
}

/** DELETE /listings/:id/photos/:photo_id */
export function useDeleteListingPhoto() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, photoId }) => api.delete(`/listings/${id}/photos/${photoId}`),
    onSuccess: (_data, { id }) => queryClient.invalidateQueries({ queryKey: listingKeys.detail(id) }),
  });
}

/** PUT /listings/:id/photos/order. Body { photo_ids } lists every photo of the draft once. 409 NO_DRAFT_REVISION when the newest version is not a draft. */
export function useReorderListingPhotos() {
  return useMutation({ mutationFn: ({ id, photoIds }) => api.put(`/listings/${id}/photos/order`, { photo_ids: photoIds }) });
}

/** POST /listings/:id/photos/:photo_id/recheck -> the photo with its new automated result. */
export function useRecheckListingPhoto() {
  return useMutation({ mutationFn: ({ id, photoId }) => api.post(`/listings/${id}/photos/${photoId}/recheck`) });
}

/** POST /listings/:id/photos/:photo_id/send-to-review -> the photo. 409 PHOTO_NOT_FLAGGED when the check matched. */
export function useSendPhotoToReview() {
  return useMutation({ mutationFn: ({ id, photoId }) => api.post(`/listings/${id}/photos/${photoId}/send-to-review`) });
}

/** POST /listings/:id/submit -> listing detail. 409 NO_DRAFT_REVISION, PHOTO_REPLACEMENT_REQUIRED; 422 on `photos`. */
export function useSubmitListing() {
  const afterChange = useAfterChange();
  return useMutation({ mutationFn: (id) => api.post(`/listings/${id}/submit`), onSettled: afterChange });
}
