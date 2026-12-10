import { Router } from 'express';
import {
  handleCreateSupportMessage,
  handleCreateSupportMessageForStaff,
  handleCreateSupportRequest,
  handleGetSupportAttachment,
  handleGetSupportAttachmentForStaff,
  handleGetSupportRequest,
  handleGetSupportRequestForStaff,
  handleListSupportRequests,
} from '../controllers/supportController.js';
import {
  MAX_SUPPORT_ATTACHMENTS,
  SUPPORT_ATTACHMENT_FIELD,
  SUPPORT_FIELD_BYTES,
  SUPPORT_STAFF_PERMISSION,
} from '../config/support.js';
import { authenticate } from '../middlewares/authenticate.js';
import { adminRouteFor } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { supportMessageLimiter, supportRequestLimiter } from '../middlewares/rateLimit.js';
import { uploadImages } from '../middlewares/upload.js';
import { validate } from '../middlewares/validate.js';
import {
  createSupportRequestValidator,
  listSupportRequestsValidator,
  supportAttachmentValidator,
  supportMessageValidator,
  supportRequestIdValidator,
} from '../validators/supportValidator.js';

// FR-37c, FR-37d, FR-40d. Any account that may log in, so a suspended user can still ask for help.
// The owner routes return only the caller's own; anyone else gets 404. Administrators holding
// `reports` are served by the first route of each pair.
const supportRoute = Router();

supportRoute.use(noStore, authenticate);

const staff = adminRouteFor(SUPPORT_STAFF_PERMISSION);
const attachmentUpload = uploadImages(
  [{ name: SUPPORT_ATTACHMENT_FIELD, maxCount: MAX_SUPPORT_ATTACHMENTS }],
  { fieldSize: SUPPORT_FIELD_BYTES },
);

supportRoute.post(
  '/',
  supportRequestLimiter,
  attachmentUpload,
  createSupportRequestValidator,
  validate,
  handleCreateSupportRequest,
);
supportRoute.get('/', listSupportRequestsValidator, validate, handleListSupportRequests);

supportRoute.get('/:id', staff, supportRequestIdValidator, validate, handleGetSupportRequestForStaff);
supportRoute.get('/:id', supportRequestIdValidator, validate, handleGetSupportRequest);

supportRoute.get(
  '/:id/attachments/:attachment_id',
  staff,
  supportAttachmentValidator,
  validate,
  handleGetSupportAttachmentForStaff,
);
supportRoute.get(
  '/:id/attachments/:attachment_id',
  supportAttachmentValidator,
  validate,
  handleGetSupportAttachment,
);

supportRoute.post(
  '/:id/messages',
  staff,
  supportMessageLimiter,
  attachmentUpload,
  supportMessageValidator,
  validate,
  handleCreateSupportMessageForStaff,
);
supportRoute.post(
  '/:id/messages',
  supportMessageLimiter,
  attachmentUpload,
  supportMessageValidator,
  validate,
  handleCreateSupportMessage,
);

export default supportRoute;
