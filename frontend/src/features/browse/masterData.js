import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

// Master data changes rarely: keep it for an hour.
const STALE = 60 * 60 * 1000;

/** GET /districts -> [{ id, name_bn, name_en, division_name_en }] */
export function useDistricts() {
  return useQuery({
    queryKey: ['masterData', 'districts'],
    queryFn: async () => (await api.get('/districts')).items,
    staleTime: STALE,
  });
}

/** GET /districts/:id/upazilas -> [{ id, district_id, name_bn, name_en }] */
export function useUpazilas(districtId) {
  return useQuery({
    queryKey: ['masterData', 'upazilas', districtId],
    queryFn: async () => (await api.get(`/districts/${districtId}/upazilas`)).items,
    enabled: Boolean(districtId),
    staleTime: STALE,
  });
}

/** GET /crops (paged, limit 100) -> [{ id, name_bn, name_en, is_active, aliases: [{ id, alias, lang }] }] */
export function useCrops() {
  return useQuery({
    queryKey: ['masterData', 'crops'],
    queryFn: async () => (await api.get('/crops', { params: { limit: 100 } })).items,
    staleTime: STALE,
  });
}

/** GET /units (paged, limit 100) -> [{ id, code, name_bn, name_en, kg_equivalent, is_active }] */
export function useUnits() {
  return useQuery({
    queryKey: ['masterData', 'units'],
    queryFn: async () => (await api.get('/units', { params: { limit: 100 } })).items,
    staleTime: STALE,
  });
}
