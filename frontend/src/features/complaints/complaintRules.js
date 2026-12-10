import { ROLES } from '@/lib/constants';

/** The complaint types the server takes (backend `COMPLAINT_TYPES`). */
export const COMPLAINT_TYPES = ['missing_quantity', 'wrong_crop', 'damage', 'spoilage', 'spec_mismatch'];

/** The statuses a complaint can be filtered by (backend `COMPLAINT_STATUSES`). */
export const COMPLAINT_STATUSES = ['open', 'farmer_responded', 'resolved'];

/** Outcomes of a resolved complaint (backend `COMPLAINT_OUTCOMES`). */
export const COMPLAINT_OUTCOMES = ['rejected', 'adjustment', 'partial_refund', 'full_refund'];

/**
 * Why the buyer cannot report a problem on this order now, or `null` when they can. Pure: the clock comes in as `now`.
 * The server decides in the end (it answers 409 with a code); this only decides what the page offers.
 * 'notBuyer' | 'complained' | 'accepted' | 'notOpen' (nothing delivered to inspect) | 'ended' (the inspection period is over)
 */
export function complaintBlock(order, now = Date.now()) {
  if (!order || order.my_role !== ROLES.BUYER) return 'notBuyer';
  if (order.acceptance_status === 'complained') return 'complained';
  if (['accepted', 'auto_accepted'].includes(order.acceptance_status)) return 'accepted';
  if (
    order.order_status !== 'confirmed' ||
    order.delivery_status !== 'delivered' ||
    order.acceptance_status !== 'pending'
  ) {
    return 'notOpen';
  }
  if (order.inspection_ends_at && Date.parse(order.inspection_ends_at) <= now) return 'ended';
  return null;
}

/** Evidence of the complaint itself (`responseId` null) or of one response. */
export const evidenceOf = (evidence, responseId = null) =>
  (evidence ?? []).filter((item) => (item.response_id ?? null) === responseId);
