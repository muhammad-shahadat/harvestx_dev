// FR-30, FR-37a. Stable codes; the client words them in Bengali or English.

// The values of the complaint_type and complaint_resolution enums (FR-30c, FR-30f).
export const COMPLAINT_TYPES = [
  'missing_quantity',
  'wrong_crop',
  'damage',
  'spoilage',
  'spec_mismatch',
];
export const COMPLAINT_OUTCOMES = ['rejected', 'adjustment', 'partial_refund', 'full_refund'];
export const COMPLAINT_STATUSES = ['open', 'farmer_responded', 'resolved'];

// Outcomes for which the administrator enters an amount (decision 14).
export const OUTCOMES_WITH_AMOUNT = ['adjustment', 'partial_refund'];

export const COMPLAINT_TEXT_MAX = 2000;
// 2000 Bengali characters take up to 6000 bytes in a multipart field.
export const COMPLAINT_FIELD_BYTES = 8 * 1024;
export const COMPLAINT_REASON_MAX = 500;

export const COMPLAINT_EVIDENCE_FIELD = 'evidence';
export const MAX_COMPLAINT_PHOTOS = 5;
export const COMPLAINT_UPLOAD_FOLDER = 'complaints';

// FR-30f: administrators holding `refunds` resolve complaints.
export const COMPLAINT_STAFF_PERMISSION = 'refunds';

export const ACCEPTANCE_NOTIFICATIONS = {
  accepted: 'order.delivery_accepted',
  autoAccepted: 'order.delivery_auto_accepted',
};

export const COMPLAINT_NOTIFICATIONS = {
  created: 'complaint.created',
  responded: 'complaint.response_added',
  resolved: 'complaint.resolved',
};
