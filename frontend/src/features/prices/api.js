import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/**
 * GET /price-gaps -> { currency, price_unit: 'kg', is_estimate, items, pagination }.
 * Item: { crop_id, crop_name_bn/en, farm_gate, dhaka_retail, harvestx }. Each figure is
 * { price_per_kg (string | null), source, date, market_name_bn/en (not on harvestx), is_estimate, message }.
 * `message` is "No recent data" when the figure is missing.
 */
export function usePriceGaps(page) {
  return useQuery({
    queryKey: ['prices', 'gaps', page],
    queryFn: () => api.get('/price-gaps', { params: { page } }),
    placeholderData: keepPreviousData,
  });
}

/**
 * GET /crops/:id/price-gap?quantity_kg=. The three figures above plus `assumptions` { <name>: { value, source, date } },
 * `quantity_kg`, `is_default_quantity`, `earnings` ({ traditional: { gross, weight_deduction, commission, transport, net },
 * harvestx: { gross, commission, net } } or null) and `earnings_message`.
 */
export function useCropPriceGap(cropId, quantityKg) {
  return useQuery({
    queryKey: ['prices', 'crop', cropId, quantityKg ?? null],
    queryFn: () => api.get(`/crops/${cropId}/price-gap`, { params: quantityKg ? { quantity_kg: quantityKg } : {} }),
    placeholderData: keepPreviousData,
  });
}
