import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

/**
 * POST /reports. Body: { target_type: 'listing' | 'message' | 'user' | 'demand_request' | 'demand_offer',
 * target_id, reason: 'misleading' | 'abusive' | 'suspicious' | 'spam' | 'other', note? (up to 1000) }.
 */
export function useCreateReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body) => api.post('/reports', body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reports', 'mine'] }),
  });
}

/**
 * GET /users/me/reports (paged). Item: { id, target_type, target_id, reason, note, status, outcome, handled_at,
 * created_at, updated_at }. `status`: open | under_review | action_taken | dismissed; `outcome` is the staff text.
 */
export function useMyReports(page) {
  return useQuery({
    queryKey: ['reports', 'mine', page],
    queryFn: () => api.get('/users/me/reports', { params: { page } }),
    placeholderData: keepPreviousData,
  });
}
