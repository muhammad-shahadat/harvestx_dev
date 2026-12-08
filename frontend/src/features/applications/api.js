import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, uploadFile } from '@/lib/api';
import { ME_KEY } from '@/features/auth/api';

export const APPLICATIONS_KEY = ['applications', 'me'];

/**
 * GET /applications/me (paged, newest first, limit 100).
 * Item: { id, kind: 'farmer' | 'buyer', status, decision_reason, submitted_at, decided_at, supersedes_id, details }.
 * farmer details: { full_name, district_id, upazila_id, farm_address, farmer_card_last4 } (the card number never comes back);
 * buyer details: { business_name, business_type, contact_person, mobile, address_line, district_id, upazila_id }.
 * Documents are not returned to the applicant.
 */
export function useOwnApplications() {
  return useQuery({
    queryKey: APPLICATIONS_KEY,
    queryFn: async () => (await api.get('/applications/me', { params: { limit: 100 } })).items,
  });
}

/**
 * POST /applications/farmer or /applications/buyer, multipart. Call with `{ formData, onProgress }`.
 * 201 returns the new application. 409 APPLICATION_PENDING when one is already under review.
 */
export function useSubmitApplication(kind) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ formData, onProgress }) => uploadFile(`/applications/${kind}`, formData, { onProgress }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['applications'] });
      queryClient.invalidateQueries({ queryKey: ['dashboards'] });
      queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
  });
}
