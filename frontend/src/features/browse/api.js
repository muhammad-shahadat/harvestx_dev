import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/**
 * GET /listings. `params`: { q, district_id, upazila_id, crop_id, page }. Items are listing cards:
 * { id, crop_id, crop_name_bn/en, variety, district_*, upazila_*, unit_id, unit_code, unit_name_bn/en,
 * available_quantity, min_purchase_quantity, availability_date, asking_price (null = price on request),
 * price_negotiable, farmer_grade, grade_source, published_at, cover_photo_url }.
 */
export function useListings(params) {
  return useQuery({
    queryKey: ['browse', 'listings', params],
    queryFn: () => api.get('/listings', { params }),
    placeholderData: keepPreviousData,
  });
}

/** GET /upazilas/:id/listings (same cards, paged). */
export function useUpazilaListings(upazilaId, page) {
  return useQuery({
    queryKey: ['browse', 'upazila', upazilaId, 'listings', page],
    queryFn: () => api.get(`/upazilas/${upazilaId}/listings`, { params: { page } }),
    placeholderData: keepPreviousData,
  });
}

/**
 * GET /upazilas/:id/retail-prices -> { price_kind: 'retail', items, pagination }.
 * Item: { id, crop_id, crop_name_bn/en, market_id, market_name_bn/en, price, unit_id, unit_code, unit_name_bn/en,
 * observed_on (YYYY-MM-DD), source }.
 */
export function useRetailPrices(upazilaId) {
  return useQuery({
    queryKey: ['browse', 'upazila', upazilaId, 'retailPrices'],
    queryFn: () => api.get(`/upazilas/${upazilaId}/retail-prices`, { params: { limit: 50 } }),
  });
}

/**
 * GET /listings/:id. Card fields plus description, pickup_area, packaging [{ packaging_type, weight_kg }],
 * photos [{ id, position, width, height, url }], farmer { id, full_name, verified, district_*, upazila_* },
 * allowed_actions ('chat', 'order' for an active buyer, else []), apply_hint ('APPLY_AS_BUYER' for general users).
 */
export function useListing(id, enabled = true) {
  return useQuery({
    queryKey: ['browse', 'listing', id],
    queryFn: () => api.get(`/listings/${id}`),
    enabled: Boolean(enabled && id),
  });
}

/**
 * GET /listings/:id/aggregation (buyer role only). { listing_id, unit: 'kg', applies, threshold_kg, total_kg,
 * remaining_kg, status, deadline_at, reached_at }. `applies: false` when the crop has no threshold here.
 */
export function useListingAggregation(id, enabled) {
  return useQuery({
    queryKey: ['browse', 'listing', id, 'aggregation'],
    queryFn: () => api.get(`/listings/${id}/aggregation`),
    enabled,
  });
}

/**
 * GET /listings/:id/delivery-check?address_id= (buyer role only).
 * { supported, reasons: ['PICKUP_AREA_NOT_COVERED' | 'DELIVERY_AREA_NOT_COVERED' | 'ROUTE_NOT_SUPPORTED'],
 * delivery_fee_guide, origin, destination }.
 */
export function useDeliveryCheck(id, addressId, enabled) {
  return useQuery({
    queryKey: ['browse', 'listing', id, 'deliveryCheck', addressId],
    queryFn: () => api.get(`/listings/${id}/delivery-check`, { params: { address_id: addressId } }),
    enabled: Boolean(enabled && addressId),
  });
}
