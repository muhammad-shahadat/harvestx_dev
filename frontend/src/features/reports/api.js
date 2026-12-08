import { useMutation } from '@tanstack/react-query';
import { api } from '@/lib/api';

/**
 * POST /reports. Body: { target_type: 'listing' | 'message' | 'user' | 'demand_request' | 'demand_offer',
 * target_id, reason: 'misleading' | 'abusive' | 'suspicious' | 'spam' | 'other', note? (up to 1000) }.
 */
export function useCreateReport() {
  return useMutation({ mutationFn: (body) => api.post('/reports', body) });
}
