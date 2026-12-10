import { Router } from 'express';
import {
  handleCreateResponse,
  handleCreateResponseForStaff,
  handleGetComplaint,
  handleGetComplaintForStaff,
  handleGetEvidence,
  handleGetEvidenceForStaff,
  handleListComplaints,
} from '../controllers/complaintController.js';
import {
  COMPLAINT_EVIDENCE_FIELD,
  COMPLAINT_FIELD_BYTES,
  COMPLAINT_STAFF_PERMISSION,
  MAX_COMPLAINT_PHOTOS,
} from '../config/complaints.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireRole, staffRouteFor } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { complaintResponseLimiter } from '../middlewares/rateLimit.js';
import { uploadImages } from '../middlewares/upload.js';
import { validate } from '../middlewares/validate.js';
import {
  complaintIdValidator,
  complaintResponseValidator,
  evidenceValidator,
  listComplaintsValidator,
} from '../validators/complaintValidator.js';

// FR-30, FR-40g, decision 19. No role guard for the parties: a withdrawn farmer still follows and
// answers complaints on their orders. The model queries return only the caller's own; anyone else
// gets 404. Administrators holding `refunds` are served by the first route of each pair.
const complaintRoute = Router();

complaintRoute.use(noStore, authenticate);

const staff = [staffRouteFor(COMPLAINT_STAFF_PERMISSION), requireRole('admin')];
const evidenceUpload = uploadImages(
  [{ name: COMPLAINT_EVIDENCE_FIELD, maxCount: MAX_COMPLAINT_PHOTOS }],
  { fieldSize: COMPLAINT_FIELD_BYTES },
);

complaintRoute.get('/', listComplaintsValidator, validate, handleListComplaints);

complaintRoute.get('/:id', staff, complaintIdValidator, validate, handleGetComplaintForStaff);
complaintRoute.get('/:id', complaintIdValidator, validate, handleGetComplaint);

complaintRoute.get(
  '/:id/evidence/:attachment_id',
  staff,
  evidenceValidator,
  validate,
  handleGetEvidenceForStaff,
);
complaintRoute.get('/:id/evidence/:attachment_id', evidenceValidator, validate, handleGetEvidence);

complaintRoute.post(
  '/:id/responses',
  staff,
  complaintResponseLimiter,
  evidenceUpload,
  complaintResponseValidator,
  validate,
  handleCreateResponseForStaff,
);
complaintRoute.post(
  '/:id/responses',
  complaintResponseLimiter,
  evidenceUpload,
  complaintResponseValidator,
  validate,
  handleCreateResponse,
);

export default complaintRoute;
