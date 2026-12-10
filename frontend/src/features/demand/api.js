import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { chatKeys } from '@/features/chat/api';

export const demandKeys = {
  all: ['demand'],
  board: (filters) => ['demand', 'board', filters],
  mine: (page) => ['demand', 'mine', page],
  detail: (id) => ['demand', 'detail', id],
  offersOn: (id, page) => ['demand', 'offersOn', id, page],
  myOffers: (page) => ['demand', 'myOffers', page],
  offer: (id) => ['demand', 'offer', id],
};

// A request or offer changes the dashboards, notifications and chat lists too, so every mutation refreshes the module.
function useRefresh() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: demandKeys.all });
    queryClient.invalidateQueries({ queryKey: ['dashboards'] });
  };
}

/**
 * GET /demand-requests (farmer; open requests, paged; filters district_id, crop_id). Item: { id, crop_id, crop_name_bn/en,
 * quantity, unit_id, unit_code, unit_name_bn/en, district_id, district_name_bn/en, upazila_id, upazila_name_bn/en,
 * required_by, max_price_per_unit, notes, status, created_at, buyer: { id, business_name, business_type } }.
 */
export function useDemandBoard({ page, districtId, cropId }) {
  const params = { page, district_id: districtId || undefined, crop_id: cropId || undefined };
  return useQuery({
    queryKey: demandKeys.board(params),
    queryFn: () => api.get('/demand-requests', { params }),
    placeholderData: keepPreviousData,
  });
}

/** GET /buyers/me/demand-requests (paged). The board item plus `offer_count` (active and locked offers). */
export function useMyDemandRequests(page) {
  return useQuery({
    queryKey: demandKeys.mine(page),
    queryFn: () => api.get('/buyers/me/demand-requests', { params: { page } }),
    placeholderData: keepPreviousData,
  });
}

/** GET /demand-requests/:id. Same fields as the board item. A farmer sees it while it is open or when they made an offer. */
export function useDemandRequest(id) {
  return useQuery({ queryKey: demandKeys.detail(id), queryFn: () => api.get(`/demand-requests/${id}`) });
}

/**
 * POST /demand-requests { crop_id, quantity, unit_id, district_id, upazila_id, required_by, max_price_per_unit?, notes? }
 * -> 201 the request. Contact details in the notes are hidden by the server (the message says so).
 */
export function useCreateDemandRequest() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body) => api.post('/demand-requests', body),
    onSuccess: refresh,
  });
}

/** POST /demand-requests/:id/close. 409 DEMAND_REQUEST_NOT_OPEN. Chats and orders from its offers go on. */
export function useCloseDemandRequest() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (id) => api.post(`/demand-requests/${id}/close`),
    onSuccess: refresh,
    onError: refresh,
  });
}

/**
 * GET /demand-requests/:id/offers (buyer of the request; paged, newest first, removed ones left out). Item: { id,
 * demand_id, farmer_id, quantity, unit_id, unit_code, unit_name_bn/en, price_per_unit, available_on, listing_id, note,
 * status ('active' | 'locked' | 'withdrawn'), locked_at, created_at, updated_at, farmer: { id, full_name,
 * is_verified_farmer, district_id, upazila_id }, listing: { id, status, is_live } | null }.
 */
export function useOffersOnRequest(id, page) {
  return useQuery({
    queryKey: demandKeys.offersOn(id, page),
    queryFn: () => api.get(`/demand-requests/${id}/offers`, { params: { page } }),
    placeholderData: keepPreviousData,
  });
}

/**
 * GET /farmers/me/demand-offers (paged). The offer fields above plus `listing` and `demand` { id, status, crop_id,
 * crop_name_bn/en, quantity, unit_code, district_id, upazila_id, required_by, max_price_per_unit, buyer: { id,
 * business_name, business_type } }. `limit` is for the lookup on the request page.
 */
export function useMyOffers(page, limit) {
  return useQuery({
    queryKey: [...demandKeys.myOffers(page), limit],
    queryFn: () => api.get('/farmers/me/demand-offers', { params: { page, limit } }),
    placeholderData: keepPreviousData,
  });
}

/**
 * POST /demand-requests/:id/offers { quantity, unit_id, price_per_unit, available_on, listing_id?, note? } -> 201 the
 * offer. 409 OFFER_ALREADY_EXISTS (one live offer per request), 409 DEMAND_REQUEST_NOT_OPEN, 403 OFFER_BLOCKED,
 * 422 LISTING_NOT_APPROVED | LISTING_CROP_MISMATCH.
 */
export function useCreateOffer(demandId) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body) => api.post(`/demand-requests/${demandId}/offers`, body),
    onSuccess: refresh,
    // A 409 means the record changed: read it again so the page shows what is true now.
    onError: (err) => err?.status === 409 && refresh(),
  });
}

/** PATCH /demand-offers/:id (only while `active`; 409 OFFER_LOCKED | OFFER_NOT_ACTIVE | DEMAND_REQUEST_NOT_OPEN). */
export function useEditOffer() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, body }) => api.patch(`/demand-offers/${id}`, body),
    onSuccess: refresh,
    onError: (err) => err?.status === 409 && refresh(),
  });
}

/** POST /demand-offers/:id/withdraw. */
export function useWithdrawOffer() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (id) => api.post(`/demand-offers/${id}/withdraw`),
    onSuccess: refresh,
    onError: (err) => err?.status === 409 && refresh(),
  });
}

/** PUT /demand-offers/:id/listing { listing_id } (only while `locked` with no listing; 409 OFFER_NOT_LOCKED | OFFER_LISTING_ALREADY_LINKED). */
export function useLinkOfferListing() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, listingId }) => api.put(`/demand-offers/${id}/listing`, { listing_id: listingId }),
    onSuccess: refresh,
    onError: (err) => err?.status === 409 && refresh(),
  });
}

/** POST /conversations { offer_id } -> the conversation (201 new, 200 existing). Starting it locks the offer. */
export function useStartOfferChat() {
  const refresh = useRefresh();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (offerId) => api.post('/conversations', { offer_id: offerId }),
    onSuccess: () => {
      refresh();
      queryClient.invalidateQueries({ queryKey: chatKeys.lists });
    },
  });
}
