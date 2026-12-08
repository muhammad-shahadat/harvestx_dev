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

/**
 * GET /dashboards/farmer (farmer role). Used here for `listings.counts` ({ [listing_status]: n }, all pages).
 * Also: inquiries, orders, payouts, demand_offers (each with counts or totals and the newest 5 items).
 */
export function useFarmerDashboard() {
  return useQuery({ queryKey: ['dashboards', 'farmer'], queryFn: () => api.get('/dashboards/farmer') });
}
