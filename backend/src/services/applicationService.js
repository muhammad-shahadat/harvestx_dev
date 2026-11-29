import createHttpError from 'http-errors';
import { hasDefaultAddress, insertAddress } from '../models/addressModel.js';
import { updateUserRole } from '../models/adminUserModel.js';
import {
  findApplicantId,
  findBuyerDetailsForApproval,
  findFarmerDetailsForApproval,
  findLastApplicationOfKind,
  findOwnApplicationById,
  hasPendingApplication,
  insertApplication,
  insertApplicationDocument,
  insertBuyerDetails,
  insertFarmerDetails,
  lockApplication,
  updateApplicationDecision,
} from '../models/applicationModel.js';
import { insertPrivateAttachment } from '../models/attachmentModel.js';
import { insertAuditEntry } from '../models/auditModel.js';
import { findUploadLimits } from '../models/businessSettingModel.js';
import { insertNotification } from '../models/notificationModel.js';
import { upsertBuyerProfile, upsertFarmerProfile } from '../models/profileModel.js';
import { lockUserById } from '../models/userModel.js';
import { encryptField } from '../utils/fieldCrypto.js';
import { detectImageType } from '../utils/imageType.js';
import { requireMatchingUpazila } from './addressService.js';
import { lockActorAndTarget } from './staffGuardService.js';

const RESUBMITTABLE = ['rejected', 'correction_requested'];

const requireNoPending = async (client, userId) => {
  if (await hasPendingApplication(client, userId)) {
    throw createHttpError(409, 'You already have an application under review', {
      code: 'APPLICATION_PENDING',
    });
  }
};

// Run before uploading, so a request that is bound to fail does not upload anything.
// submitApplication checks again with the user row locked.
export const prepareSubmission = async (client, userId, details) => {
  await requireMatchingUpazila(client, details.upazila_id, details.district_id);
  await requireNoPending(client, userId);
  return findUploadLimits(client);
};

// `files` is multer's { field: [file] }; `documents` lists the fields the route accepts.
export const checkDocuments = (files, documents, { maxBytes, allowedTypes }) => {
  const errors = [];
  const checked = [];

  for (const { name, required } of documents) {
    const sent = files?.[name] ?? [];
    if (required && sent.length === 0) {
      errors.push({ field: name, message: 'This file is required' });
    }
    for (const { buffer } of sent) {
      const type = detectImageType(buffer);
      if (!type || !allowedTypes.includes(type.mimeType)) {
        errors.push({ field: name, message: 'The file must be a JPEG, PNG or WebP image' });
      } else if (buffer.length > maxBytes) {
        errors.push({ field: name, message: `The file must be at most ${maxBytes} bytes` });
      } else {
        checked.push({ docType: name, mimeType: type.mimeType, buffer });
      }
    }
  }

  if (errors.length > 0) {
    throw createHttpError(422, 'Validation failed', { code: 'VALIDATION_FAILED', errors });
  }
  return checked;
};

const insertDetails = {
  farmer: (client, applicationId, { farmer_card_number: cardNumber, ...details }) =>
    insertFarmerDetails(client, applicationId, {
      ...details,
      farmer_card_number_enc: encryptField(cardNumber),
      farmer_card_last4: cardNumber.slice(-4),
    }),
  buyer: insertBuyerDetails,
};

// FR-3d, FR-4c: a resubmission is a new row that points at the one it replaces.
export const submitApplication = async (client, userId, { kind, details, assets }) => {
  // Locked first, as in a decision, so the two cannot deadlock or both see no pending row.
  const user = await lockUserById(client, userId);
  if (user?.role !== 'general_user') {
    throw createHttpError(403, 'You may not do this', { code: 'FORBIDDEN' });
  }
  if (user.account_status !== 'active') {
    throw createHttpError(403, 'This account is suspended', { code: 'ACCOUNT_SUSPENDED' });
  }
  await requireNoPending(client, userId);

  const last = await findLastApplicationOfKind(client, userId, kind);
  const applicationId = await insertApplication(client, userId, {
    kind,
    supersedesId: RESUBMITTABLE.includes(last?.status) ? last.id : null,
  });
  await insertDetails[kind](client, applicationId, details);

  for (const asset of assets) {
    const attachmentId = await insertPrivateAttachment(client, { ...asset, uploadedBy: userId });
    await insertApplicationDocument(client, applicationId, attachmentId, asset.docType);
  }
  return findOwnApplicationById(client, userId, applicationId);
};

const approveFarmer = async (client, { userId, applicationId }) => {
  const details = await findFarmerDetailsForApproval(client, applicationId);
  await upsertFarmerProfile(client, userId, {
    districtId: details.district_id,
    upazilaId: details.upazila_id,
    applicationId,
  });
};

const approveBuyer = async (client, { userId, applicationId }) => {
  const details = await findBuyerDetailsForApproval(client, applicationId);
  const addressId = await insertAddress(client, userId, {
    label: null,
    district_id: details.district_id,
    upazila_id: details.upazila_id,
    address_line: details.address_line,
    landmark: null,
    purpose: 'delivery',
    is_default: !(await hasDefaultAddress(client, userId)),
  });
  await upsertBuyerProfile(client, userId, {
    businessName: details.business_name,
    businessType: details.business_type,
    contactPerson: details.contact_person,
    businessMobile: details.mobile,
    addressId,
    applicationId,
  });
};

const DECISIONS = {
  approve: { status: 'approved', notification: 'application.approved' },
  reject: { status: 'rejected', notification: 'application.rejected' },
  request_correction: {
    status: 'correction_requested',
    notification: 'application.correction_requested',
  },
};

const applicationNotFound = () =>
  createHttpError(404, 'Application not found', { code: 'APPLICATION_NOT_FOUND' });

// FR-3b, FR-4b, FR-36a, FR-36h, FR-37a. Runs inside the caller's transaction.
export const decideApplication = async (
  client,
  { decision, actorId, applicationId, reason = null, ip },
) => {
  const userId = await findApplicantId(client, applicationId);
  if (!userId) {
    throw applicationNotFound();
  }
  const { target } = await lockActorAndTarget(client, {
    actorId,
    targetId: userId,
    permission: 'approvals',
  });
  const application = await lockApplication(client, applicationId);
  if (!application) {
    throw applicationNotFound();
  }
  if (application.status !== 'pending') {
    throw createHttpError(409, 'The application is already decided', {
      code: 'APPLICATION_ALREADY_DECIDED',
    });
  }

  const { status, notification } = DECISIONS[decision];
  const oldValues = { status: application.status };
  const newValues = { status };

  if (decision === 'approve') {
    if (target.role !== 'general_user' || target.account_status !== 'active') {
      throw createHttpError(409, 'The applicant cannot be approved now', {
        code: 'APPLICANT_NOT_ELIGIBLE',
      });
    }
    const approve = application.kind === 'farmer' ? approveFarmer : approveBuyer;
    await approve(client, { userId, applicationId: application.id });
    // The application kinds are also the role names.
    await updateUserRole(client, userId, application.kind);
    oldValues.role = target.role;
    newValues.role = application.kind;
  }

  const decided = await updateApplicationDecision(client, application.id, {
    status,
    decidedBy: actorId,
    reason,
  });
  await insertAuditEntry(client, {
    actorId,
    action: `application.${decision}`,
    entityType: 'role_application',
    entityId: application.id,
    reason,
    oldValues,
    newValues,
    ip,
  });
  await insertNotification(client, {
    userId,
    type: notification,
    params: reason === null ? { kind: application.kind } : { kind: application.kind, reason },
    entityType: 'role_application',
    entityId: application.id,
  });
  return decided;
};
