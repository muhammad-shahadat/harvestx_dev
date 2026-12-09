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

export const adminUserKeys = {
  all: ['admin', 'users'],
  list: (params) => ['admin', 'users', 'list', params],
  detail: (id) => ['admin', 'users', 'detail', id],
};

/**
 * GET /admin/users (user_management). Params: role, status, q, page, limit.
 * Item: { id, email, full_name, role, account_status, last_login_at, created_at, has_farmer_profile, has_buyer_profile }.
 */
export function useAdminUsers(params) {
  return useQuery({
    queryKey: adminUserKeys.list(params),
    queryFn: () => api.get('/admin/users', { params }),
    placeholderData: (previous) => previous,
  });
}

/**
 * GET /admin/users/:id. { id, email, full_name, mobile_number, preferred_language, role, account_status,
 * email_verified_at, last_login_at, created_at, farmer_profile | null, buyer_profile | null,
 * restrictions: [{ id, action: suspend | ban | reinstate, reason, actor_id, created_at }] }.
 */
export function useAdminUser(id) {
  return useQuery({ queryKey: adminUserKeys.detail(id), queryFn: () => api.get(`/admin/users/${id}`) });
}

/**
 * POST /admin/users/:id/{suspend|ban|reinstate} body { reason } (required, 500), and
 * POST /admin/users/:id/withdraw-verification (needs `approvals`). `action` is the last path part.
 * 409 INVALID_ACCOUNT_STATUS, STAFF_ACCOUNT, NOT_A_FARMER: the record is read again.
 */
export function useUserAction() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: adminUserKeys.all });
  return useMutation({
    mutationFn: ({ id, action, reason }) => api.post(`/admin/users/${id}/${action}`, { reason }),
    onSuccess: refresh,
    onError: refresh,
  });
}

export const adminStaffKeys = {
  all: ['admin', 'staff'],
  list: (params) => ['admin', 'staff', 'list', params],
};

/** GET /admin/staff (user_management). Item: { id, email, full_name, mobile_number, role, account_status, last_login_at, created_at, permissions: [] }. */
export function useAdminStaff(params) {
  return useQuery({
    queryKey: adminStaffKeys.list(params),
    queryFn: () => api.get('/admin/staff', { params }),
    placeholderData: (previous) => previous,
  });
}

function useStaffMutation(mutationFn) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: adminStaffKeys.all });
  return useMutation({ mutationFn, onSuccess: refresh, onError: refresh });
}

/** POST /admin/staff body { full_name, email, role: admin | logistics_operator, permissions[], mobile_number?, preferred_language? }. 201. 409 EMAIL_TAKEN. */
export const useCreateStaff = () => useStaffMutation((body) => api.post('/admin/staff', body));
/** PUT /admin/staff/:id/permissions body { permissions[] }: the full set replaces the old one. 409 CANNOT_REMOVE_OWN_USER_MANAGEMENT. */
export const useReplaceStaffPermissions = () =>
  useStaffMutation(({ id, permissions }) => api.put(`/admin/staff/${id}/permissions`, { permissions }));
/** POST /admin/staff/:id/{deactivate|reactivate}, optional body { reason }. 409 CANNOT_DEACTIVATE_SELF, INVALID_ACCOUNT_STATUS. */
export const useStaffStatus = () =>
  useStaffMutation(({ id, action, reason }) => api.post(`/admin/staff/${id}/${action}`, reason ? { reason } : undefined));

/**
 * GET /admin/audit-entries (audit_view). Params: actor_id, entity_type, entity_id, action, from, to (YYYY-MM-DD, Dhaka), page, limit.
 * Item: { id, actor_id, actor_type, actor_name, action, entity_type, entity_id, reason, old_values, new_values, ip, created_at }.
 */
export function useAuditEntries(params) {
  return useQuery({
    queryKey: ['admin', 'audit', params],
    queryFn: () => api.get('/admin/audit-entries', { params }),
    placeholderData: (previous) => previous,
  });
}
