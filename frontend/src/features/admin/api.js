import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const adminApplicationKeys = {
  all: ['admin', 'applications'],
  list: (params) => ['admin', 'applications', 'list', params],
  detail: (id) => ['admin', 'applications', 'detail', id],
};

/**
 * GET /admin/applications (permission `approvals`), oldest first. Params: status, kind, page, limit.
 * Item: { id, kind, status, submitted_at, decided_at, user_id, applicant_name, applicant_email, details }.
 * Returns { items, pagination }.
 */
export function useAdminApplications(params) {
  return useQuery({
    queryKey: adminApplicationKeys.list(params),
    queryFn: () => api.get('/admin/applications', { params }),
    placeholderData: (previous) => previous,
  });
}

/**
 * GET /admin/applications/:id. Adds decision_reason, decided_by, supersedes_id, mobile_number, role, account_status
 * and documents: [{ attachment_id, doc_type, mime_type, byte_size, created_at }] (no storage key, no link).
 */
export function useAdminApplication(id) {
  return useQuery({
    queryKey: adminApplicationKeys.detail(id),
    queryFn: () => api.get(`/admin/applications/${id}`),
  });
}

/**
 * GET /admin/applications/:id/documents/:attachment_id -> { url, expires_at } (a short-lived link).
 * A mutation on purpose: the link is fetched when the admin clicks and is never kept in the query cache.
 */
export function useApplicationDocumentLink(applicationId) {
  return useMutation({
    mutationFn: (attachmentId) => api.get(`/admin/applications/${applicationId}/documents/${attachmentId}`),
  });
}

function useDecision(action) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }) => api.post(`/admin/applications/${id}/${action}`, reason ? { reason } : undefined),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: adminApplicationKeys.all });
      queryClient.invalidateQueries({ queryKey: ['dashboards'] });
    },
    // Already decided by someone else (409): show the real state.
    onError: () => queryClient.invalidateQueries({ queryKey: adminApplicationKeys.all }),
  });
}

/** POST /admin/applications/:id/approve (no body). The applicant's role changes. 409 APPLICATION_ALREADY_DECIDED, APPLICANT_NOT_ELIGIBLE. */
export const useApproveApplication = () => useDecision('approve');
/** POST /admin/applications/:id/reject. Body { reason } (required, 500 characters). */
export const useRejectApplication = () => useDecision('reject');
/** POST /admin/applications/:id/request-correction. Body { reason } (required, 500 characters). */
export const useRequestCorrection = () => useDecision('request-correction');
