import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/**
 * GET /dashboards/general (general_user only, 403 otherwise).
 * -> { profile, applications: [{ id, kind, status, decision_reason, submitted_at, decided_at }] }
 * `applications` holds the newest application of each kind (farmer, buyer).
 */
export function useGeneralDashboard() {
  return useQuery({ queryKey: ['dashboards', 'general'], queryFn: () => api.get('/dashboards/general') });
}
