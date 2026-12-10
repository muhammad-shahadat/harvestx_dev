// One photo per request, so a failed upload is retried on its own (FR-10d).
export const LISTING_PHOTO_FIELDS = [{ name: 'photo', maxCount: 1, required: true }];
export const CAPTURE_SOURCES = ['camera', 'gallery'];
export const LISTING_STATUSES = [
  'draft',
  'pending_approval',
  'live',
  'rejected',
  'changes_requested',
  'paused',
  'archived',
  'removed',
];
export const PHOTO_DECISIONS = ['approved', 'replacement_required', 'rejected'];
// Decisions that keep a photo out of a new submission and out of an approval (FR-36b).
export const UNUSABLE_PHOTO_DECISIONS = ['replacement_required', 'rejected'];
