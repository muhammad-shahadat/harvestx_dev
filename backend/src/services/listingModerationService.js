// FR-12, FR-36b, FR-36d. Every function runs inside the caller's transaction: it locks the listing,
// reads again, and writes the change with its audit entry and notification (FR-36h, FR-37a).
import createHttpError from 'http-errors';
import { UNUSABLE_PHOTO_DECISIONS } from '../config/listings.js';
import { insertAuditEntry } from '../models/auditModel.js';
import {
  decideRevision,
  findCurrentRevisionIdsWithPhoto,
  findLatestModerationRevision,
  findModerationListing,
  findModerationRevision,
  findPhotoForDecision,
  findRevisionForReview,
  lockListingForReview,
  publishRevision,
  rejectListing,
  removeListing,
  returnPendingListing,
  setPhotoDecision,
  supersedeRevision,
} from '../models/listingModerationModel.js';
import { insertNotification } from '../models/notificationModel.js';
import { presentRevision } from './listingPhotoView.js';
import { CLOSED } from './listingService.js';

const notFound = (code, message) => createHttpError(404, message, { code });
const conflict = (code, message) => createHttpError(409, message, { code });

const listingNotFound = () => notFound('LISTING_NOT_FOUND', 'Listing not found');
const revisionNotFound = () => notFound('REVISION_NOT_FOUND', 'Revision not found');
const photoNotFound = () => notFound('PHOTO_NOT_FOUND', 'Photo not found');

const lockListing = async (client, listingId) => {
  const listing = await lockListingForReview(client, listingId);
  if (!listing) {
    throw listingNotFound();
  }
  return listing;
};

const requireOpen = (listing) => {
  if (CLOSED.includes(listing.status)) {
    throw conflict('LISTING_NOT_EDITABLE', 'This listing is archived or removed');
  }
};

export const getModerationDetail = async (client, listingId) => {
  const listing = await findModerationListing(client, listingId);
  if (!listing) {
    throw listingNotFound();
  }
  const live = listing.live_revision_id
    ? await findModerationRevision(client, listing.live_revision_id)
    : null;
  const latest = await findLatestModerationRevision(client, listing.id);
  return {
    ...listing,
    live_revision: presentRevision(live),
    latest_revision: latest && latest.id !== live?.id ? presentRevision(latest) : null,
  };
};

const record = async (
  client,
  { actor, listing, action, entityType, entityId, reason, oldValues, newValues, notification },
) => {
  await insertAuditEntry(client, {
    actorId: actor.actorId,
    ip: actor.ip,
    action,
    entityType,
    entityId,
    reason,
    oldValues,
    newValues,
  });
  await insertNotification(client, {
    userId: listing.farmer_id,
    type: notification,
    params: reason === null ? {} : { reason },
    entityType: 'listing',
    entityId: listing.id,
  });
};

// Locks the listing, then requires the revision to be the one waiting for review.
const lockPendingRevision = async (client, revisionId) => {
  const found = await findRevisionForReview(client, revisionId);
  if (!found) {
    throw revisionNotFound();
  }
  const listing = await lockListing(client, found.listing_id);
  requireOpen(listing);
  const revision = await findRevisionForReview(client, revisionId);
  if (revision?.status !== 'pending' || listing.pending_revision_id !== revision.id) {
    throw conflict('REVISION_NOT_PENDING', 'This version is not waiting for review');
  }
  return { listing, revision };
};

// FR-12a, FR-12c.
export const approveRevision = async (client, actor, revisionId) => {
  const { listing, revision } = await lockPendingRevision(client, revisionId);
  const detail = await findModerationRevision(client, revision.id);
  if (detail.photos.some((photo) => UNUSABLE_PHOTO_DECISIONS.includes(photo.admin_image_decision))) {
    throw conflict('PHOTO_REPLACEMENT_REQUIRED', 'This version has a photo that was refused');
  }
  if (listing.live_revision_id && listing.live_revision_id !== revision.id) {
    await supersedeRevision(client, listing.live_revision_id);
  }
  await decideRevision(client, revision.id, {
    status: 'approved',
    reviewerId: actor.actorId,
    reason: null,
  });
  const status = await publishRevision(client, listing.id, revision.id);
  await record(client, {
    actor,
    listing,
    action: 'listing_revision.approve',
    entityType: 'listing_revision',
    entityId: revision.id,
    reason: null,
    oldValues: { status: 'pending', listing_status: listing.status },
    newValues: { status: 'approved', listing_status: status },
    notification: 'listing.approved',
  });
  return getModerationDetail(client, listing.id);
};

const SENT_BACK = {
  rejected: { action: 'listing_revision.reject', notification: 'listing.rejected' },
  changes_requested: {
    action: 'listing_revision.request_changes',
    notification: 'listing.changes_requested',
  },
};

// FR-12c. A live version stays live.
const sendBack = (outcome) => async (client, actor, revisionId, reason) => {
  const { listing, revision } = await lockPendingRevision(client, revisionId);
  await decideRevision(client, revision.id, {
    status: outcome,
    reviewerId: actor.actorId,
    reason,
  });
  const status = await returnPendingListing(client, listing.id, outcome);
  const { action, notification } = SENT_BACK[outcome];
  await record(client, {
    actor,
    listing,
    action,
    entityType: 'listing_revision',
    entityId: revision.id,
    reason,
    oldValues: { status: 'pending', listing_status: listing.status },
    newValues: { status: outcome, listing_status: status },
    notification,
  });
  return getModerationDetail(client, listing.id);
};

export const rejectRevision = sendBack('rejected');
export const requestRevisionChanges = sendBack('changes_requested');

// FR-36d.
export const removeByStaff = async (client, actor, listingId, reason) => {
  const listing = await lockListing(client, listingId);
  if (listing.status === 'removed') {
    throw conflict('LISTING_ALREADY_REMOVED', 'This listing is already removed');
  }
  await removeListing(client, listing.id, reason);
  await record(client, {
    actor,
    listing,
    action: 'listing.remove',
    entityType: 'listing',
    entityId: listing.id,
    reason,
    oldValues: { status: listing.status },
    newValues: { status: 'removed' },
    notification: 'listing.removed',
  });
  return getModerationDetail(client, listing.id);
};

// What a decision does to its listing. `holding` is the current revisions that show the photo.
// Each returns what the audit entry should add.
const PHOTO_EFFECTS = {
  approved: async () => ({}),

  // A submitted version with the photo goes back to the farmer; a live version stays live.
  replacement_required: async (client, { listing, holding, actor, reason }) => {
    if (holding.includes(listing.pending_revision_id)) {
      await decideRevision(client, listing.pending_revision_id, {
        status: 'changes_requested',
        reviewerId: actor.actorId,
        reason,
      });
      await returnPendingListing(client, listing.id, 'changes_requested');
    }
    return {};
  },

  // FR-36b: a photo that only an unapproved edit shows takes down that edit, not the approved
  // version buyers see. Otherwise the whole listing is rejected, and comes back only through a new
  // approval.
  rejected: async (client, { listing, holding, actor, reason }) => {
    if (listing.live_revision_id && !holding.includes(listing.live_revision_id)) {
      // The only other revision that can hold it is the newest one.
      const [editId] = holding;
      const edit = await findRevisionForReview(client, editId);
      // One already sent back is closed; the photo's own decision stops it being used again.
      if (!['draft', 'pending'].includes(edit.status)) {
        return {};
      }
      await decideRevision(client, editId, {
        status: 'rejected',
        reviewerId: actor.actorId,
        reason,
      });
      if (editId === listing.pending_revision_id) {
        await returnPendingListing(client, listing.id, 'rejected');
      }
      return { rejected_revision_id: editId };
    }
    const current = [listing.live_revision_id, listing.pending_revision_id].filter(Boolean);
    for (const revisionId of current) {
      await decideRevision(client, revisionId, {
        status: 'rejected',
        reviewerId: actor.actorId,
        reason,
      });
    }
    await rejectListing(client, listing.id, reason);
    return {};
  },
};

export const decidePhoto = async (client, actor, photoId, { decision, reason }) => {
  const found = await findPhotoForDecision(client, photoId);
  if (!found) {
    throw photoNotFound();
  }
  const listing = await lockListing(client, found.listing_id);
  requireOpen(listing);
  const photo = await findPhotoForDecision(client, found.id);
  if (photo.admin_image_decision !== null) {
    throw conflict('PHOTO_ALREADY_DECIDED', 'This photo already has a decision');
  }
  const holding = await findCurrentRevisionIdsWithPhoto(client, listing.id, photo.id);
  if (holding.length === 0) {
    throw conflict('PHOTO_NOT_IN_USE', 'The farmer has removed this photo');
  }

  await setPhotoDecision(client, photo.id, decision);
  const effect = await PHOTO_EFFECTS[decision](client, { listing, holding, actor, reason });
  const after = await findModerationListing(client, listing.id);
  await record(client, {
    actor,
    listing,
    action: 'listing_photo.decide',
    entityType: 'listing_photo',
    entityId: photo.id,
    reason,
    oldValues: { admin_image_decision: null, listing_status: listing.status },
    newValues: { admin_image_decision: decision, listing_status: after.status, ...effect },
    notification: `listing.photo_${decision}`,
  });
  return {
    id: photo.id,
    listing_id: listing.id,
    admin_image_decision: decision,
    listing_status: after.status,
  };
};
