import { matchedData } from 'express-validator';
import { withTx } from '../config/db.js';
import {
  countFlaggedPhotos,
  countModerationListings,
  findFlaggedPhotos,
  findModerationListings,
} from '../models/listingModerationModel.js';
import {
  approveRevision,
  decidePhoto,
  getModerationDetail,
  rejectRevision,
  removeByStaff,
  requestRevisionChanges,
} from '../services/listingModerationService.js';
import { presentPhoto } from '../services/listingPhotoView.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

const actorOf = (req) => ({ actorId: req.user.id, ip: req.ip ?? null });

export const handleListListingsForReview = async (req, res) => {
  const data = matchedData(req);
  const page = toPage(data);
  const filter = { status: data.status ?? null, hasPending: data.has_pending_revision ?? null };
  const payload = await withTx(async (client) => {
    const total = await countModerationListings(client, filter);
    return pagedPayload(await findModerationListings(client, filter, page), total, page);
  });
  successResponse(res, { payload });
};

export const handleGetListingForReview = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getModerationDetail(client, id));
  successResponse(res, { payload });
};

export const handleApproveRevision = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => approveRevision(client, actorOf(req), id));
  successResponse(res, { message: 'Version approved', payload });
};

// Decisions that need only a reason.
const reasonHandler = (change, message) => async (req, res) => {
  const { id, reason } = matchedData(req);
  const payload = await withTx((client) => change(client, actorOf(req), id, reason));
  successResponse(res, { message, payload });
};

export const handleRejectRevision = reasonHandler(rejectRevision, 'Version rejected');
export const handleRequestRevisionChanges = reasonHandler(
  requestRevisionChanges,
  'Changes requested',
);
export const handleRemoveListing = reasonHandler(removeByStaff, 'Listing removed');

export const handleListFlaggedImages = async (req, res) => {
  const page = toPage(matchedData(req));
  const payload = await withTx(async (client) => {
    const total = await countFlaggedPhotos(client);
    const rows = await findFlaggedPhotos(client, page);
    return pagedPayload(rows.map(presentPhoto), total, page);
  });
  successResponse(res, { payload });
};

export const handleDecidePhoto = async (req, res) => {
  const { id, decision, reason = null } = matchedData(req);
  const payload = await withTx((client) =>
    decidePhoto(client, actorOf(req), id, { decision, reason }),
  );
  successResponse(res, { message: 'Decision saved', payload });
};
