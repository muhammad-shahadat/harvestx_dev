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

export const adminListingKeys = {
  all: ['admin', 'listings'],
  list: (params) => ['admin', 'listings', 'list', params],
  detail: (id) => ['admin', 'listings', 'detail', id],
  flagged: (params) => ['admin', 'listings', 'flagged', params],
};

/**
 * GET /admin/listings (listing_moderation). Params: status, has_pending_revision ('true' | 'false'), page, limit.
 * Item: { id, farmer_id, status, live_revision_id, pending_revision_id, crop_name_bn, crop_name_en, variety,
 * revision_status, submitted_at, ai_check_summary, created_at, updated_at }. Waiting listings come first, oldest first.
 */
export function useAdminListings(params) {
  return useQuery({
    queryKey: adminListingKeys.list(params),
    queryFn: () => api.get('/admin/listings', { params }),
    placeholderData: (previous) => previous,
  });
}

/**
 * GET /admin/listings/:id. The listing row (status, unit_code, available_quantity, min_purchase_quantity,
 * availability_date, asking_price, farmer_grade, admin_note, live_revision_id, pending_revision_id, farmer_id...)
 * plus `live_revision` and `latest_revision` (null when it is the live one). A revision has crop, variety,
 * description, district, upazila, pickup_area, packaging[], photos[] (url, gps_missing, ai_result,
 * ai_crop_name_checked, admin_image_decision, farmer_sent_to_review, ai_check_automated).
 */
export function useAdminListing(id) {
  return useQuery({ queryKey: adminListingKeys.detail(id), queryFn: () => api.get(`/admin/listings/${id}`) });
}

function useModerationMutation(mutationFn) {
  const queryClient = useQueryClient();
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: adminListingKeys.all });
    queryClient.invalidateQueries({ queryKey: ['dashboards'] });
  };
  // A 409 means someone else decided first: the screen reads the real state again.
  return useMutation({ mutationFn, onSuccess: refresh, onError: refresh });
}

/**
 * POST /admin/listing-revisions/:id/{approve|reject|request-changes}. `id` is the revision id; `action` the last path
 * part; `reason` is required for reject and request-changes (500 characters), not sent for approve.
 * 409 REVISION_NOT_PENDING, PHOTO_REPLACEMENT_REQUIRED, LISTING_NOT_EDITABLE.
 */
export const useRevisionDecision = () =>
  useModerationMutation(({ id, action, reason }) =>
    api.post(`/admin/listing-revisions/${id}/${action}`, reason ? { reason } : undefined),
  );

/** POST /admin/listings/:id/remove body { reason } (required, 500). 409 LISTING_ALREADY_REMOVED. */
export const useRemoveListing = () =>
  useModerationMutation(({ id, reason }) => api.post(`/admin/listings/${id}/remove`, { reason }));

/**
 * GET /admin/flagged-images (listing_moderation), paged, oldest first. Item: { id, listing_id, farmer_id, listing_status,
 * url, crop_name_bn, crop_name_en, capture_source, captured_at, gps_missing, ai_result, ai_checked_at,
 * ai_crop_name_checked, farmer_sent_to_review, uploaded_at, ai_check_automated }.
 */
export function useFlaggedImages(params) {
  return useQuery({
    queryKey: adminListingKeys.flagged(params),
    queryFn: () => api.get('/admin/flagged-images', { params }),
    placeholderData: (previous) => previous,
  });
}

/**
 * POST /admin/listing-photos/:id/decision body { decision: approved | replacement_required | rejected, reason }.
 * A reason is required unless the decision is `approved`. 409 PHOTO_ALREADY_DECIDED, PHOTO_NOT_IN_USE.
 */
export const useDecidePhoto = () =>
  useModerationMutation(({ id, decision, reason }) =>
    api.post(`/admin/listing-photos/${id}/decision`, reason ? { decision, reason } : { decision }),
  );

export const adminReportKeys = {
  all: ['admin', 'reports'],
  list: (params) => ['admin', 'reports', 'list', params],
  detail: (id) => ['admin', 'reports', 'detail', id],
};

/**
 * GET /admin/reports (reports). Params: status, target_type, page, limit. Oldest first.
 * Item: { id, target_type, target_id, reason, note, status, outcome, handled_at, created_at, updated_at,
 * reporter_id, reporter_name, handled_by }.
 */
export function useAdminReports(params) {
  return useQuery({
    queryKey: adminReportKeys.list(params),
    queryFn: () => api.get('/admin/reports', { params }),
    placeholderData: (previous) => previous,
  });
}

/** GET /admin/reports/:id. The list item plus reporter { id, full_name, role } and `target` (by type; null if gone). */
export function useAdminReport(id) {
  return useQuery({ queryKey: adminReportKeys.detail(id), queryFn: () => api.get(`/admin/reports/${id}`) });
}

function useReportMutation(mutationFn) {
  const queryClient = useQueryClient();
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: adminReportKeys.all });
    queryClient.invalidateQueries({ queryKey: ['dashboards'] });
  };
  return useMutation({ mutationFn, onSuccess: refresh, onError: refresh });
}

/** POST /admin/reports/:id/start-review (no body): open -> under_review. 409 INVALID_REPORT_STATE. */
export const useStartReportReview = () => useReportMutation((id) => api.post(`/admin/reports/${id}/start-review`));
/** POST /admin/reports/:id/resolve body { status: action_taken | dismissed, outcome } (outcome up to 1000; the reporter reads it). */
export const useResolveReport = () =>
  useReportMutation(({ id, status, outcome }) => api.post(`/admin/reports/${id}/resolve`, { status, outcome }));

/**
 * POST /admin/conversations/:id/transcript-accesses body { reason (10 to 500), report_id, cursor?, limit? }.
 * Every call is recorded in the audit log, so it is a mutation: nothing is cached. Returns
 * { conversation: { id, buyer, farmer, ... }, items: [{ id, sender_id, body, was_masked, created_at }], next_cursor }.
 * The messages arrive oldest first; `next_cursor` is the id of the last item or null.
 * 422 when the report is not open or does not concern this conversation.
 */
export const useReadTranscript = () =>
  useMutation({
    mutationFn: ({ conversationId, reason, reportId, cursor }) =>
      api.post(`/admin/conversations/${conversationId}/transcript-accesses`, {
        reason,
        report_id: reportId,
        ...(cursor ? { cursor } : {}),
      }),
    gcTime: 0,
  });

/**
 * GET /admin/masking-events (reports). Params: since (UTC ISO), user_id, page, limit. Most masked first.
 * Item: { user_id, full_name, role, account_status, event_count, last_event_at, kinds[], contexts[] }.
 */
export function useMaskingEvents(params) {
  return useQuery({
    queryKey: ['admin', 'masking', params],
    queryFn: () => api.get('/admin/masking-events', { params }),
    placeholderData: (previous) => previous,
  });
}

/**
 * POST /admin/demand-requests/:id/remove or /admin/demand-offers/:id/remove body { reason } (required, 500).
 * `kind` is `request` or `offer`.
 */
export const useRemoveDemand = () =>
  useMutation({
    mutationFn: ({ kind, id, reason }) =>
      api.post(`/admin/${kind === 'offer' ? 'demand-offers' : 'demand-requests'}/${id}/remove`, { reason }),
  });
