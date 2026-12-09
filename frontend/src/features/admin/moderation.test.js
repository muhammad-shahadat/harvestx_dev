import { describe, expect, it } from 'vitest';
import {
  changedFields,
  dhakaDayStartIso,
  hasRefusedPhoto,
  isReportOpen,
  listingActions,
  pendingRevisionOf,
  reportConversationId,
  targetLink,
} from '@/features/admin/moderation';
import { demandRemovalSchema, resolveReportSchema, transcriptReasonSchema } from '@/features/admin/schemas';

const revision = (over = {}) => ({
  id: 'r1',
  crop_name_bn: 'ধান',
  crop_name_en: 'Rice',
  variety: 'BR28',
  description: 'Good',
  district_name_bn: 'ঢাকা',
  district_name_en: 'Dhaka',
  upazila_name_bn: 'সাভার',
  upazila_name_en: 'Savar',
  pickup_area: 'Market',
  packaging: [{ packaging_type: 'sack', weight_kg: '50.000' }],
  photos: [{ id: 'p1' }],
  ...over,
});

describe('changedFields', () => {
  it('lists only what differs between the live and the waiting version', () => {
    const live = revision();
    const next = revision({ id: 'r2', description: 'Better', photos: [{ id: 'p1' }, { id: 'p2' }] });
    expect(changedFields(live, next)).toEqual(['description', 'photos']);
  });

  it('marks every field new when there is no live version, and none when nothing waits', () => {
    expect(changedFields(null, revision())).toHaveLength(8);
    expect(changedFields(revision(), null)).toEqual([]);
  });

  it('sees a packaging weight change', () => {
    const next = revision({ packaging: [{ packaging_type: 'sack', weight_kg: '40.000' }] });
    expect(changedFields(revision(), next)).toEqual(['packaging']);
  });
});

describe('listingActions', () => {
  const waiting = revision({ id: 'r2' });

  it('finds the waiting version in the newest or the live slot', () => {
    expect(pendingRevisionOf({ pending_revision_id: 'r2', latest_revision: waiting, live_revision: revision() })).toBe(waiting);
    expect(pendingRevisionOf({ pending_revision_id: 'r2', latest_revision: null, live_revision: waiting })).toBe(waiting);
    expect(pendingRevisionOf({ pending_revision_id: null, live_revision: revision() })).toBeNull();
  });

  it('allows a decision only on an open listing with a waiting version', () => {
    const listing = { status: 'pending_approval', pending_revision_id: 'r2', latest_revision: waiting, live_revision: null };
    expect(listingActions(listing).canDecide).toBe(true);
    expect(listingActions({ ...listing, status: 'removed' })).toMatchObject({ canDecide: false, canRemove: false });
    expect(listingActions({ ...listing, pending_revision_id: null }).canDecide).toBe(false);
  });

  it('blocks approval while a photo of the waiting version is refused', () => {
    const refused = revision({ id: 'r2', photos: [{ id: 'p', admin_image_decision: 'rejected' }] });
    expect(hasRefusedPhoto(refused)).toBe(true);
    expect(hasRefusedPhoto(waiting)).toBe(false);
    const listing = { status: 'pending_approval', pending_revision_id: 'r2', latest_revision: refused, live_revision: null };
    expect(listingActions(listing).approveBlocked).toBe(true);
  });
});

describe('report helpers', () => {
  it('works on open and under review reports only', () => {
    expect(isReportOpen({ status: 'open' })).toBe(true);
    expect(isReportOpen({ status: 'under_review' })).toBe(true);
    expect(isReportOpen({ status: 'dismissed' })).toBe(false);
  });

  it('opens a chat only for a message target', () => {
    expect(reportConversationId({ target_type: 'message', target: { conversation_id: 'c1' } })).toBe('c1');
    expect(reportConversationId({ target_type: 'user', target: { id: 'u' } })).toBeNull();
  });

  it('links to the screen the admin may use', () => {
    const all = () => true;
    expect(targetLink({ target_type: 'user', target_id: 'u1' }, all).to).toBe('/admin/users/u1');
    expect(targetLink({ target_type: 'listing', target_id: 'l1' }, all).to).toBe('/admin/listings/l1');
    expect(targetLink({ target_type: 'demand_offer', target_id: 'o1' }, all).to).toBe('/admin/demand?kind=offer&id=o1');
    expect(targetLink({ target_type: 'demand_request', target_id: 'd1' }, all).to).toBe('/admin/demand?kind=request&id=d1');
    expect(targetLink({ target_type: 'message', target_id: '5' }, all)).toBeNull();
    expect(targetLink({ target_type: 'user', target_id: 'u1' }, () => false)).toBeNull();
  });

  it('turns a Dhaka day into the UTC instant it starts', () => {
    expect(dhakaDayStartIso('2026-12-10')).toBe('2026-12-09T18:00:00.000Z');
    expect(dhakaDayStartIso('')).toBe('');
    expect(dhakaDayStartIso('2026-02-30')).toBe('');
  });
});

describe('moderation schemas', () => {
  it('needs a chat reason of at least 10 characters', () => {
    expect(transcriptReasonSchema.safeParse({ reason: '   ' }).success).toBe(false);
    expect(transcriptReasonSchema.safeParse({ reason: 'too short' }).success).toBe(false);
    expect(transcriptReasonSchema.safeParse({ reason: 'Checking a threat in the chat' }).success).toBe(true);
  });

  it('needs an outcome and a known resolution', () => {
    expect(resolveReportSchema.safeParse({ status: 'dismissed', outcome: '' }).success).toBe(false);
    expect(resolveReportSchema.safeParse({ status: 'open', outcome: 'x' }).success).toBe(false);
    expect(resolveReportSchema.safeParse({ status: 'action_taken', outcome: 'User suspended' }).success).toBe(true);
  });

  it('needs an id shaped like a uuid', () => {
    expect(demandRemovalSchema.safeParse({ kind: 'offer', id: '123' }).success).toBe(false);
    expect(demandRemovalSchema.safeParse({ kind: 'offer', id: '3f2b8c1e-9d4a-4b6e-8f10-1a2b3c4d5e6f' }).success).toBe(true);
  });
});
