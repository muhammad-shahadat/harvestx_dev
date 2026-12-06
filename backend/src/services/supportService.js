// FR-37c, FR-37d, FR-37a, FR-36h, FR-40d: support requests, their messages and attachments. Every
// function runs inside the caller's transaction; files are uploaded by the controller between
// transactions. The text is not masked: only the requester and staff read it, and
// masking_events has no context for it.
import createHttpError from 'http-errors';
import { SUPPORT_NOTIFICATIONS, SUPPORT_STAFF_PERMISSION } from '../config/support.js';
import { insertPrivateAttachment } from '../models/attachmentModel.js';
import { findUploadLimits } from '../models/businessSettingModel.js';
import {
  SUPPORT_STAFF,
  findSupportAttachment,
  findSupportMessages,
  findSupportRequest,
  insertMessageAttachment,
  insertSupportMessage,
  insertSupportRequest,
  isConversationOfUser,
  isOrderOfUser,
  isSupportAssignee,
  lockSupportRequest,
  updateSupportRequest,
} from '../models/supportModel.js';
import { formatOfMimeType } from '../utils/imageType.js';
import { auditChange, changedValues } from './auditService.js';
import { notifyStaff, notifyUser } from './notificationService.js';
import { createSignedImageUrl } from './uploadService.js';

const requestNotFound = () =>
  createHttpError(404, 'Support request not found', { code: 'SUPPORT_REQUEST_NOT_FOUND' });

export const getSupportRequest = async (client, scope, requestId) => {
  const request = await findSupportRequest(client, scope, requestId);
  if (!request) {
    throw requestNotFound();
  }
  return { ...request, messages: await findSupportMessages(client, scope, requestId) };
};

// A missing order or chat and somebody else's are the same answer.
const assertOwnLinks = async (client, userId, { orderId, conversationId }) => {
  if (orderId && !(await isOrderOfUser(client, userId, orderId))) {
    throw createHttpError(404, 'Order not found', { code: 'ORDER_NOT_FOUND' });
  }
  if (conversationId && !(await isConversationOfUser(client, userId, conversationId))) {
    throw createHttpError(404, 'Conversation not found', { code: 'CONVERSATION_NOT_FOUND' });
  }
};

// Run before uploading, so a request that is bound to fail does not upload anything.
export const prepareSupportRequest = async (client, userId, links) => {
  await assertOwnLinks(client, userId, links);
  return findUploadLimits(client);
};

const saveMessage = async (client, scope, { requestId, authorId, body }, assets) => {
  const message = await insertSupportMessage(client, scope, { requestId, authorId, body });
  if (!message) {
    throw requestNotFound();
  }
  for (const asset of assets) {
    const attachmentId = await insertPrivateAttachment(client, {
      storageKey: asset.storageKey,
      mimeType: asset.mimeType,
      byteSize: asset.byteSize,
      uploadedBy: authorId,
    });
    await insertMessageAttachment(client, message.id, attachmentId);
  }
  return message;
};

export const createSupportRequest = async (client, userId, data, assets) => {
  await assertOwnLinks(client, userId, data);
  const id = await insertSupportRequest(client, userId, data);
  if (!id) {
    throw requestNotFound();
  }
  const scope = { ownerId: userId };
  await saveMessage(client, scope, { requestId: id, authorId: userId, body: data.body }, assets);
  return getSupportRequest(client, scope, id);
};

const lockOpenRequest = async (client, scope, requestId) => {
  const request = await lockSupportRequest(client, scope, requestId);
  if (!request) {
    throw requestNotFound();
  }
  if (request.status === 'closed') {
    throw createHttpError(409, 'The support request is closed', {
      code: 'SUPPORT_REQUEST_CLOSED',
    });
  }
  return request;
};

export const prepareSupportMessage = async (client, scope, requestId) => {
  await lockOpenRequest(client, scope, requestId);
  return findUploadLimits(client);
};

// A staff answer hands the request to the requester; the requester writing again hands it back,
// reopening a resolved one.
const statusAfterReply = (request, isStaff) => {
  if (isStaff) {
    return request.status === 'resolved' ? 'resolved' : 'waiting_on_user';
  }
  if (['waiting_on_user', 'resolved'].includes(request.status)) {
    return request.assigned_to ? 'in_progress' : 'open';
  }
  return request.status;
};

const noticeFor = (type, requestId, extra = {}) => ({
  type,
  params: { support_request_id: requestId, ...extra },
  entityType: 'support_request',
  entityId: requestId,
});

// FR-37d: staff replies are visible to the requester, who is told of each one.
export const addSupportMessage = async (client, authorId, scope, requestId, { body }, assets) => {
  const request = await lockOpenRequest(client, scope, requestId);
  const message = await saveMessage(client, scope, { requestId, authorId, body }, assets);
  await updateSupportRequest(client, scope, requestId, {
    status: statusAfterReply(request, message.is_staff),
    assignedTo: request.assigned_to,
  });
  const notice = noticeFor(SUPPORT_NOTIFICATIONS.reply, requestId);
  if (message.is_staff) {
    await notifyUser(client, { ...notice, userId: request.requester_id });
  } else if (
    request.assigned_to &&
    (await isSupportAssignee(client, request.assigned_to, SUPPORT_STAFF_PERMISSION))
  ) {
    await notifyUser(client, { ...notice, userId: request.assigned_to });
  } else {
    await notifyStaff(client, SUPPORT_STAFF_PERMISSION, notice);
  }
  return getSupportRequest(client, scope, requestId);
};

// FR-37d, FR-40d: a short-lived link, only after the file was found for this caller.
export const getSupportAttachmentLink = async (client, scope, requestId, attachmentId) => {
  const file = await findSupportAttachment(client, scope, requestId, attachmentId);
  if (!file) {
    throw createHttpError(404, 'Attachment not found', { code: 'ATTACHMENT_NOT_FOUND' });
  }
  return createSignedImageUrl(file.storage_key, formatOfMimeType(file.mime_type));
};

// FR-37d, FR-36h. `changes.assignedTo` is undefined when it was not sent and null to unassign.
export const manageSupportRequest = async (client, actor, requestId, changes) => {
  const before = await lockOpenRequest(client, SUPPORT_STAFF, requestId);
  const after = {
    status: changes.status ?? before.status,
    assigned_to: changes.assignedTo === undefined ? before.assigned_to : changes.assignedTo,
  };
  const diff = changedValues(before, after, ['status', 'assigned_to']);
  if (!diff) {
    return getSupportRequest(client, SUPPORT_STAFF, requestId);
  }
  const reassigned = 'assigned_to' in diff.newValues;
  if (
    reassigned &&
    after.assigned_to &&
    !(await isSupportAssignee(client, after.assigned_to, SUPPORT_STAFF_PERMISSION))
  ) {
    const message = 'The assignee must be an active administrator with the reports permission';
    throw createHttpError(422, 'Validation failed', {
      code: 'VALIDATION_FAILED',
      errors: [{ field: 'assigned_to', message }],
    });
  }
  await updateSupportRequest(client, SUPPORT_STAFF, requestId, {
    status: after.status,
    assignedTo: after.assigned_to,
  });
  await auditChange(client, actor, {
    action: 'support_request.update',
    entityType: 'support_request',
    entityId: requestId,
    ...diff,
  });
  if ('status' in diff.newValues) {
    await notifyUser(client, {
      ...noticeFor(SUPPORT_NOTIFICATIONS.statusChanged, requestId, { status: after.status }),
      userId: before.requester_id,
    });
  }
  if (reassigned && after.assigned_to && after.assigned_to !== actor.actorId) {
    await notifyUser(client, {
      ...noticeFor(SUPPORT_NOTIFICATIONS.assigned, requestId),
      userId: after.assigned_to,
    });
  }
  return getSupportRequest(client, SUPPORT_STAFF, requestId);
};
