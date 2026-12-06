// FR-37c, FR-37d. Support requests. Stable codes; the client words them in Bengali or English.

// The values of the support_status enum.
export const SUPPORT_STATUSES = ['open', 'in_progress', 'waiting_on_user', 'resolved', 'closed'];

export const SUPPORT_SUBJECT_MAX = 150;
export const SUPPORT_BODY_MAX = 2000;
// 2000 Bengali characters take up to 6000 bytes in a multipart field.
export const SUPPORT_FIELD_BYTES = 8 * 1024;

export const SUPPORT_ATTACHMENT_FIELD = 'attachments';
export const MAX_SUPPORT_ATTACHMENTS = 5;
export const SUPPORT_UPLOAD_FOLDER = 'support';

// FR-37d: administrators holding `reports` answer support requests.
export const SUPPORT_STAFF_PERMISSION = 'reports';

export const SUPPORT_NOTIFICATIONS = {
  reply: 'support.reply_added',
  statusChanged: 'support.status_changed',
  assigned: 'support.assigned',
};
