import { matchedData } from 'express-validator';
import { BUYER_DOCUMENTS, FARMER_DOCUMENTS } from '../config/applications.js';
import { withTx } from '../config/db.js';
import { countOwnApplications, findOwnApplications } from '../models/applicationModel.js';
import {
  checkDocuments,
  prepareSubmission,
  submitApplication,
} from '../services/applicationService.js';
import { withUploadedImages } from '../services/uploadService.js';
import { pagedPayload, toPage } from '../utils/pagination.js';
import { successResponse } from '../utils/response.js';

// Check, upload, then write: the uploads happen between the two transactions.
const handleSubmit = (kind, documents) => async (req, res) => {
  const details = matchedData(req, { locations: ['body'] });
  const userId = req.user.id;

  const limits = await withTx((client) => prepareSubmission(client, userId, details));
  const files = checkDocuments(req.files, documents, limits);
  const application = await withUploadedImages(files, { folder: 'applications' }, (assets) =>
    withTx((client) => submitApplication(client, userId, { kind, details, assets })),
  );

  successResponse(res, { status: 201, message: 'Application submitted', payload: application });
};

export const handleSubmitFarmerApplication = handleSubmit('farmer', FARMER_DOCUMENTS);
export const handleSubmitBuyerApplication = handleSubmit('buyer', BUYER_DOCUMENTS);

export const handleListOwnApplications = async (req, res) => {
  const page = toPage(matchedData(req));
  const payload = await withTx(async (client) => {
    const total = await countOwnApplications(client, req.user.id);
    return pagedPayload(await findOwnApplications(client, req.user.id, page), total, page);
  });
  successResponse(res, { payload });
};
