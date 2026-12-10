import { Router } from 'express';
import {
  handleListComplaintsForStaff,
  handleResolveComplaint,
} from '../controllers/complaintController.js';
import { COMPLAINT_STAFF_PERMISSION } from '../config/complaints.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import {
  listStaffComplaintsValidator,
  resolveComplaintValidator,
} from '../validators/complaintValidator.js';

// FR-30f, FR-35c, FR-36h: administrators holding `refunds`.
const adminComplaintRoute = Router();

adminComplaintRoute.use(
  noStore,
  authenticate,
  requireRole('admin'),
  requirePermission(COMPLAINT_STAFF_PERMISSION),
);

adminComplaintRoute.get('/', listStaffComplaintsValidator, validate, handleListComplaintsForStaff);
adminComplaintRoute.post(
  '/:id/resolve',
  resolveComplaintValidator,
  validate,
  handleResolveComplaint,
);

export default adminComplaintRoute;
