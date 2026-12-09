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

/**
 * GET /dashboards/buyer (buyer role). `conversations` { total, unread_count, items }, `orders` { counts, items },
 * `payments` { totals: [{ status, count, total_amount }], items }, `deliveries` { counts, items }, `demand_requests`
 * { counts: { open | closed | expired | removed: n }, items: [{ id, status, crop_name_*, quantity, unit_code, required_by,
 * offer_count, created_at }] }. Each list holds the newest 5.
 */
export function useBuyerDashboard() {
  return useQuery({ queryKey: ['dashboards', 'buyer'], queryFn: () => api.get('/dashboards/buyer') });
}

/**
 * GET /dashboards/admin. Only the sections the admin has a permission for are present:
 * pending_approvals, flagged_images, reports, open_complaints, payment_discrepancies ({ count, items }),
 * refunds, payouts, aggregation_progress ({ counts: { status: n }, items }).
 */
export function useAdminDashboard() {
  return useQuery({ queryKey: ['dashboards', 'admin'], queryFn: () => api.get('/dashboards/admin') });
}
