import { dhakaInputToIso } from '@/lib/format';

/** The version waiting for review: the newest one, or the live one when only that exists. Null when nothing waits. */
export function pendingRevisionOf(listing) {
  if (!listing?.pending_revision_id) return null;
  return [listing.latest_revision, listing.live_revision].find((r) => r?.id === listing.pending_revision_id) ?? null;
}

// What the reviewer compares, as plain comparable text.
const FIELDS = [
  ['crop', (r) => `${r.crop_name_bn}|${r.crop_name_en}`],
  ['variety', (r) => r.variety ?? ''],
  ['description', (r) => r.description ?? ''],
  ['district', (r) => `${r.district_name_bn}|${r.district_name_en}`],
  ['upazila', (r) => `${r.upazila_name_bn}|${r.upazila_name_en}`],
  ['pickup_area', (r) => r.pickup_area ?? ''],
  ['packaging', (r) => (r.packaging ?? []).map((p) => `${p.packaging_type}:${p.weight_kg}`).join(',')],
  ['photos', (r) => (r.photos ?? []).map((p) => p.id).join(',')],
];

export const COMPARED_FIELDS = FIELDS.map(([name]) => name);

/** Names of the fields where `pending` differs from `live`. With no live version every field is new. */
export function changedFields(live, pending) {
  if (!pending) return [];
  if (!live) return COMPARED_FIELDS;
  return FIELDS.filter(([, read]) => read(live) !== read(pending)).map(([name]) => name);
}

/** A photo a reviewer already refused: the version holding it cannot be approved. */
export const hasRefusedPhoto = (revision) =>
  (revision?.photos ?? []).some((p) => p.admin_image_decision === 'replacement_required' || p.admin_image_decision === 'rejected');

/** What the reviewer may do with a listing, from its state. */
export function listingActions(listing) {
  const pending = pendingRevisionOf(listing);
  return {
    pending,
    canDecide: Boolean(pending) && listing.status !== 'removed' && listing.status !== 'archived',
    approveBlocked: hasRefusedPhoto(pending),
    canRemove: listing.status !== 'removed',
  };
}

/** A report can be worked on until it is closed. */
export const isReportOpen = (report) => report.status === 'open' || report.status === 'under_review';

/** The conversation of a message report, or null for any other target. */
export const reportConversationId = (report) =>
  report.target_type === 'message' ? (report.target?.conversation_id ?? null) : null;

/** `YYYY-MM-DD` typed as a Dhaka day -> UTC ISO instant for the start of that day. '' when it is not a valid date. */
export const dhakaDayStartIso = (day) => (day ? dhakaInputToIso(`${day}T00:00`) : '');

/** Where an admin goes to act on a report's target. `can` checks a permission. Null when there is nothing to open. */
export function targetLink(report, can) {
  const { target_type: type, target_id: id } = report;
  if (type === 'user') return can('user_management') ? { to: `/admin/users/${id}`, label: 'user' } : null;
  if (type === 'listing') return can('listing_moderation') ? { to: `/admin/listings/${id}`, label: 'listing' } : null;
  if (type === 'demand_request' || type === 'demand_offer') {
    if (!can('listing_moderation')) return null;
    return { to: `/admin/demand?kind=${type === 'demand_offer' ? 'offer' : 'request'}&id=${id}`, label: 'demand' };
  }
  return null;
}
