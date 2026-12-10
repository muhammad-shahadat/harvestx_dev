import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

// Catalogue, settings, prices and coverage (FE-Step 25). Every list below is for admins; the shapes are in each hook's note.
const ROOT = ['admin', 'catalogue'];

function useCatalogueMutation(mutationFn, { also = [] } = {}) {
  const queryClient = useQueryClient();
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ROOT });
    // Pickers and public pages read the same data under other keys.
    for (const key of also) queryClient.invalidateQueries({ queryKey: key });
  };
  // A 409 or 404 means the record moved: read it again.
  return useMutation({ mutationFn, onSuccess: refresh, onError: refresh });
}

const useList = (name, url, params, extra = {}) =>
  useQuery({
    queryKey: [...ROOT, name, params ?? null],
    queryFn: () => api.get(url, { params }),
    placeholderData: keepPreviousData,
    ...extra,
  });

const MASTER = [['masterData']];

/** GET /crops?include_inactive=true (master_data) -> { items: [{ id, name_bn, name_en, is_active, aliases: [{ id, alias, lang }] }], pagination }. */
export const useAdminCrops = (params) => useList('crops', '/crops', { include_inactive: true, ...params });
/** POST /admin/crops { name_bn, name_en } -> the crop. */
export const useCreateCrop = () => useCatalogueMutation((body) => api.post('/admin/crops', body), { also: MASTER });
/** PATCH /admin/crops/:id { name_bn?, name_en?, is_active? }. */
export const useUpdateCrop = () =>
  useCatalogueMutation(({ id, ...body }) => api.patch(`/admin/crops/${id}`, body), { also: MASTER });
/** POST /admin/crops/:id/aliases { alias, lang: bn | en }. */
export const useAddCropAlias = () =>
  useCatalogueMutation(({ id, ...body }) => api.post(`/admin/crops/${id}/aliases`, body), { also: MASTER });
/** DELETE /admin/crops/:id/aliases/:alias_id. */
export const useRemoveCropAlias = () =>
  useCatalogueMutation(({ id, aliasId }) => api.delete(`/admin/crops/${id}/aliases/${aliasId}`), { also: MASTER });

/** GET /units?include_inactive=true -> { items: [{ id, code, name_bn, name_en, kg_equivalent, is_active }], pagination }. */
export const useAdminUnits = (params) => useList('units', '/units', { include_inactive: true, ...params });
/** POST /admin/units { code, name_bn, name_en, kg_equivalent }. */
export const useCreateUnit = () => useCatalogueMutation((body) => api.post('/admin/units', body), { also: MASTER });
/** PATCH /admin/units/:id { name_bn?, name_en?, kg_equivalent?, is_active? }. Old orders keep the factor they were made with. */
export const useUpdateUnit = () =>
  useCatalogueMutation(({ id, ...body }) => api.patch(`/admin/units/${id}`, body), { also: MASTER });

/** GET /districts -> { items: [{ id, name_bn, name_en, division_name_en }] } (not paged). */
export const useAdminDistricts = () =>
  useQuery({ queryKey: [...ROOT, 'districts'], queryFn: () => api.get('/districts') });
/** PATCH /admin/districts/:id { name_bn?, name_en? }. */
export const useUpdateDistrict = () =>
  useCatalogueMutation(({ id, ...body }) => api.patch(`/admin/districts/${id}`, body), { also: MASTER });
/** GET /districts/:id/upazilas -> { items: [{ id, district_id, name_bn, name_en }] } (not paged). */
export const useAdminUpazilas = (districtId) =>
  useQuery({
    queryKey: [...ROOT, 'upazilas', districtId],
    queryFn: () => api.get(`/districts/${districtId}/upazilas`),
    enabled: Boolean(districtId),
  });
/** POST /admin/upazilas { district_id, name_bn, name_en }. */
export const useCreateUpazila = () => useCatalogueMutation((body) => api.post('/admin/upazilas', body), { also: MASTER });
/** PATCH /admin/upazilas/:id { name_bn?, name_en? }. */
export const useUpdateUpazila = () =>
  useCatalogueMutation(({ id, ...body }) => api.patch(`/admin/upazilas/${id}`, body), { also: MASTER });

/** GET /markets?include_inactive=true -> { items: [{ id, name_bn, name_en, district_id, upazila_id, is_dhaka_reference, is_active }], pagination }. */
export const useAdminMarkets = (params) => useList('markets', '/markets', { include_inactive: true, ...params });
/** POST /admin/markets { name_bn, name_en, district_id, upazila_id?, is_dhaka_reference? }. */
export const useCreateMarket = () => useCatalogueMutation((body) => api.post('/admin/markets', body), { also: MASTER });
/** PATCH /admin/markets/:id { name_bn?, name_en?, upazila_id? (null clears), is_dhaka_reference?, is_active? }. */
export const useUpdateMarket = () =>
  useCatalogueMutation(({ id, ...body }) => api.patch(`/admin/markets/${id}`, body), { also: MASTER });

/**
 * GET /admin/business-settings (settings) -> { items: [{ key, value, version, effective_from, set_by }] }, not paged.
 * `value` is text for numbers, `{ mode, amount | rate }` for platform_charge, a list of mime types for image_allowed_types, or null.
 */
export const useBusinessSettings = () =>
  useQuery({ queryKey: [...ROOT, 'settings'], queryFn: () => api.get('/admin/business-settings') });
/** GET /admin/business-settings/:key/versions -> { items: [{ id, key, value, version, effective_from, set_by, reason, created_at }], pagination }, newest first. */
export const useSettingVersions = (key, page) =>
  useQuery({
    queryKey: [...ROOT, 'settings', key, 'versions', page],
    queryFn: () => api.get(`/admin/business-settings/${key}/versions`, { params: { page, limit: 10 } }),
    enabled: Boolean(key),
    placeholderData: keepPreviousData,
  });
/** POST /admin/business-settings/:key/versions { value, reason } (reason required, 500 characters). */
export const useChangeSetting = () =>
  useCatalogueMutation(({ key, value, reason }) => api.post(`/admin/business-settings/${key}/versions`, { value, reason }), {
    also: [['dashboards']],
  });

/** GET /policies/:kind/:version -> { id, kind, version, body_bn, body_en, effective_from, created_at }. */
export const usePolicyVersion = (kind, version) =>
  useQuery({
    queryKey: ['policies', 'version', kind, version],
    queryFn: () => api.get(`/policies/${kind}/${version}`),
    enabled: Boolean(kind && version),
  });
/** POST /admin/policies { kind, body_bn, body_en } -> the new version. Orders keep the version they were shown. */
export const usePublishPolicy = () =>
  useCatalogueMutation((body) => api.post('/admin/policies', body), { also: [['policies']] });

/**
 * GET /admin/promotions (settings) -> { items: [{ id, name, kind: percent | fixed, value, starts_at, ends_at, district_id, crop_id,
 * min_subtotal, is_active, created_at, updated_at }], pagination }.
 */
export const usePromotions = (params) => useList('promotions', '/admin/promotions', params);
/** POST /admin/promotions { name, kind, value, starts_at, ends_at, district_id?, crop_id?, min_subtotal?, is_active? }. */
export const useCreatePromotion = () => useCatalogueMutation((body) => api.post('/admin/promotions', body));
/** PATCH /admin/promotions/:id: same fields, all optional; null clears district_id, crop_id and min_subtotal. */
export const useUpdatePromotion = () =>
  useCatalogueMutation(({ id, ...body }) => api.patch(`/admin/promotions/${id}`, body));

/**
 * GET /admin/price-entries (price_entries). Params: price_type, crop_id, market_id, page, limit.
 * Item: { id, price_type, crop_id, crop_name_bn/en, market_id, market_name_bn/en, district_id, price, unit_id, unit_code, price_per_kg,
 * observed_on, source, is_expired, expired_at, expired_reason, is_current, created_at, updated_at }.
 */
export const usePriceEntries = (params) => useList('priceEntries', '/admin/price-entries', params);
/** POST /admin/price-entries { price_type, crop_id, market_id, price, unit_id, observed_on, source }. */
export const useCreatePriceEntry = () =>
  useCatalogueMutation((body) => api.post('/admin/price-entries', body), { also: [['prices']] });
/** PATCH /admin/price-entries/:id: any of the fields above plus `reason` (required). */
export const useCorrectPriceEntry = () =>
  useCatalogueMutation(({ id, ...body }) => api.patch(`/admin/price-entries/${id}`, body), { also: [['prices']] });
/** POST /admin/price-entries/:id/expire { reason? }. */
export const useExpirePriceEntry = () =>
  useCatalogueMutation(({ id, reason }) => api.post(`/admin/price-entries/${id}/expire`, reason ? { reason } : {}), {
    also: [['prices']],
  });
/** GET /admin/price-entries/:id/revisions -> { items: [{ id, old_values, new_values, changed_by, reason, changed_at }], pagination }. */
export const usePriceEntryRevisions = (id, page) =>
  useQuery({
    queryKey: [...ROOT, 'priceEntries', id, 'revisions', page],
    queryFn: () => api.get(`/admin/price-entries/${id}/revisions`, { params: { page, limit: 10 } }),
    enabled: Boolean(id),
    placeholderData: keepPreviousData,
  });

/**
 * GET /admin/service-areas (settings or logistics) -> { items: [{ id, district_id, district_name_bn/en, upazila_id | null,
 * upazila_name_bn/en, supports_pickup, supports_delivery, is_active }], pagination }. No upazila = the whole district.
 */
export const useServiceAreas = (params) => useList('serviceAreas', '/admin/service-areas', params);
/** POST /admin/service-areas { district_id, upazila_id?, supports_pickup?, supports_delivery?, is_active? }. */
export const useCreateServiceArea = () => useCatalogueMutation((body) => api.post('/admin/service-areas', body));
/** PATCH /admin/service-areas/:id { supports_pickup?, supports_delivery?, is_active? }. */
export const useUpdateServiceArea = () =>
  useCatalogueMutation(({ id, ...body }) => api.patch(`/admin/service-areas/${id}`, body));
/** GET /admin/delivery-routes -> { items: [{ id, origin_district_id, origin_district_name_bn/en, destination_district_id, destination_district_name_bn/en, is_active, base_fee | null }], pagination }. */
export const useDeliveryRoutes = (params) => useList('deliveryRoutes', '/admin/delivery-routes', params);
/** POST /admin/delivery-routes { origin_district_id, destination_district_id, is_active?, base_fee? }. */
export const useCreateDeliveryRoute = () => useCatalogueMutation((body) => api.post('/admin/delivery-routes', body));
/** PATCH /admin/delivery-routes/:id { is_active?, base_fee? (null clears) }. */
export const useUpdateDeliveryRoute = () =>
  useCatalogueMutation(({ id, ...body }) => api.patch(`/admin/delivery-routes/${id}`, body));

/**
 * GET /admin/aggregation-thresholds (settings) -> { items: [{ id, district_id, district_name_bn/en, crop_id, crop_name_bn/en,
 * min_kg, is_active, set_by, created_at, deactivated_at }], pagination }.
 */
export const useThresholds = (params) => useList('thresholds', '/admin/aggregation-thresholds', params);
/** POST /admin/aggregation-thresholds { district_id, crop_id, min_kg, reason? }. Replaces the active one. */
export const useSetThreshold = () =>
  useCatalogueMutation((body) => api.post('/admin/aggregation-thresholds', body), { also: [['dashboards']] });
/** POST /admin/aggregation-thresholds/:id/deactivate { reason? }. */
export const useDeactivateThreshold = () =>
  useCatalogueMutation(({ id, reason }) => api.post(`/admin/aggregation-thresholds/${id}/deactivate`, reason ? { reason } : {}), {
    also: [['dashboards']],
  });
