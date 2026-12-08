import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ME_KEY } from '@/features/auth/api';

/**
 * PATCH /users/me. Body: any of `full_name`, `mobile_number` (null removes it), `preferred_language` ('bn' | 'en');
 * at least one is required. Returns the updated profile.
 */
export function useUpdateMe() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body) => api.patch('/users/me', body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ME_KEY }),
  });
}

export const ADDRESSES_KEY = ['account', 'addresses'];

/**
 * GET /users/me/addresses (paged, limit 100 so all are on one screen).
 * Item: { id, label, district_id, district_name_bn, district_name_en, upazila_id, upazila_name_bn, upazila_name_en,
 * address_line, landmark, purpose: 'pickup' | 'delivery' | 'both', is_default, created_at, updated_at }.
 */
export function useAddresses() {
  return useQuery({
    queryKey: ADDRESSES_KEY,
    queryFn: async () => (await api.get('/users/me/addresses', { params: { limit: 100 } })).items,
  });
}

/** POST /users/me/addresses. Body: label?, district_id, upazila_id, address_line, landmark?, purpose?, is_default?. */
export function useCreateAddress() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body) => api.post('/users/me/addresses', body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ADDRESSES_KEY }),
  });
}

/** PATCH /users/me/addresses/:id with any of the create fields (at least one). */
export function useUpdateAddress() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }) => api.patch(`/users/me/addresses/${id}`, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ADDRESSES_KEY }),
  });
}

/** POST /users/me/addresses/:id/archive. 409 ADDRESS_IN_USE for the approved business address. */
export function useArchiveAddress() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) => api.post(`/users/me/addresses/${id}/archive`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ADDRESSES_KEY }),
  });
}
