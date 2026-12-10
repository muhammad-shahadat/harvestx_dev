import { z } from 'zod';
import { PERMISSIONS, ROLES } from '@/lib/constants';

// Messages are i18n keys. Rules mirror backend/src/validators/staffValidator.js.
export const STAFF_ROLE_OPTIONS = [ROLES.ADMIN, ROLES.LOGISTICS_OPERATOR];
export const PERMISSION_LIST = Object.values(PERMISSIONS);
export const STAFF_FORM_FIELDS = ['full_name', 'email', 'role', 'permissions'];

export const staffSchema = z.object({
  full_name: z.string().trim().min(1, 'validation.required').max(100, 'validation.nameTooLong'),
  email: z
    .string()
    .trim()
    .min(1, 'validation.required')
    .max(254, 'validation.emailTooLong')
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'validation.email'),
  role: z.enum(STAFF_ROLE_OPTIONS, { message: 'validation.required' }),
  // An empty list is allowed: an account may hold no permission.
  permissions: z.array(z.enum(PERMISSION_LIST)),
});

export const emptyStaffForm = { full_name: '', email: '', role: ROLES.LOGISTICS_OPERATOR, permissions: [] };

/** The body of POST /admin/staff. */
export const toStaffBody = (values) => ({
  full_name: values.full_name.trim(),
  email: values.email.trim(),
  role: values.role,
  permissions: PERMISSION_LIST.filter((p) => values.permissions.includes(p)),
});

// Rules mirror backend/src/validators/reportValidator.js and demandRequestValidator.js.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const REPORT_RESOLUTIONS = ['action_taken', 'dismissed'];

export const resolveReportSchema = z.object({
  status: z.enum(REPORT_RESOLUTIONS, { message: 'validation.required' }),
  outcome: z.string().trim().min(1, 'validation.required').max(1000, 'validation.tooLong'),
});

/** The reason for reading a chat: at least 10 characters (backend), at most 500. */
export const transcriptReasonSchema = z.object({
  reason: z.string().trim().min(10, 'admin.reports.reasonShort').max(500, 'validation.tooLong'),
});

export const demandRemovalSchema = z.object({
  kind: z.enum(['request', 'offer'], { message: 'validation.required' }),
  id: z.string().trim().regex(UUID, 'admin.demand.idInvalid'),
});
