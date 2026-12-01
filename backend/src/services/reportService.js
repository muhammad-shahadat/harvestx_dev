// FR-15, FR-36c, FR-13f. Every function runs inside the caller's transaction.
import createHttpError from 'http-errors';
import {
  isComplaintLinkedToConversation,
  isReportLinkedToConversation,
  isSupportRequestLinkedToConversation,
} from '../models/caseLinkModel.js';
import { findConversationForStaff } from '../models/conversationModel.js';
import { findTranscriptMessages } from '../models/messageModel.js';
import {
  findReportForStaff,
  findReportTargetForStaff,
  findVisibleReportTarget,
  insertReport,
  lockReport,
  updateReportStatus,
} from '../models/reportModel.js';
import { auditChange } from './auditService.js';
import { notifyUser } from './notificationService.js';

const reportNotFound = () => createHttpError(404, 'Report not found', { code: 'REPORT_NOT_FOUND' });
const invalidState = () =>
  createHttpError(409, 'The report is not in a state that allows this', {
    code: 'INVALID_REPORT_STATE',
  });
const invalidField = (field, message) =>
  createHttpError(422, 'Validation failed', { code: 'VALIDATION_FAILED', errors: [{ field, message }] });

// FR-15a, FR-41i. The reporter must be able to see what they report, so the endpoint cannot be
// used to probe for records they have no access to.
export const createReport = async (client, reporter, { targetType, targetId, reason, note }) => {
  const target = await findVisibleReportTarget(client, reporter.id, {
    type: targetType,
    id: targetId,
    isFarmer: reporter.role === 'farmer',
  });
  if (!target) {
    throw createHttpError(404, 'Nothing to report was found', { code: 'REPORT_TARGET_NOT_FOUND' });
  }
  if (target.owner_id === reporter.id) {
    throw invalidField('target_id', 'You cannot report yourself or your own content');
  }
  return insertReport(client, reporter.id, { type: targetType, id: targetId, reason, note });
};

export const getReportForStaff = async (client, reportId) => {
  const report = await findReportForStaff(client, reportId);
  if (!report) {
    throw reportNotFound();
  }
  const target = await findReportTargetForStaff(client, {
    type: report.target_type,
    id: report.target_id,
  });
  return { ...report, target };
};

const lockReportIn = async (client, reportId, allowed) => {
  const report = await lockReport(client, reportId);
  if (!report) {
    throw reportNotFound();
  }
  if (!allowed.includes(report.status)) {
    throw invalidState();
  }
  return report;
};

export const startReportReview = async (client, actor, reportId) => {
  await lockReportIn(client, reportId, ['open']);
  return updateReportStatus(client, reportId, {
    status: 'under_review',
    outcome: null,
    handledBy: actor.actorId,
    handled: false,
  });
};

// FR-15b, FR-36c, FR-36h, FR-37a. The action itself (suspending a user, removing a listing) is
// taken through its own endpoint; this records the outcome and tells the reporter.
export const resolveReport = async (client, actor, reportId, { status, outcome }) => {
  const before = await lockReportIn(client, reportId, ['open', 'under_review']);
  const report = await updateReportStatus(client, reportId, {
    status,
    outcome,
    handledBy: actor.actorId,
    handled: true,
  });
  await auditChange(client, actor, {
    action: 'report.resolve',
    entityType: 'report',
    entityId: reportId,
    reason: outcome,
    oldValues: { status: before.status, outcome: before.outcome },
    newValues: { status, outcome },
  });
  await notifyUser(client, {
    userId: before.reporter_id,
    type: 'report.resolved',
    params: { status },
    entityType: 'report',
    entityId: reportId,
  });
  return report;
};

const LINK_CHECKS = {
  report_id: isReportLinkedToConversation,
  complaint_id: isComplaintLinkedToConversation,
  support_request_id: isSupportRequestLinkedToConversation,
};

// FR-13f, FR-36h, FR-40g. Every page read is an access and gets its own `chat.read` entry. The
// entry names the case and the messages shown, never their text.
export const readTranscript = async (
  client,
  actor,
  conversationId,
  { reason, linkField, linkId, cursor, limit },
) => {
  const conversation = await findConversationForStaff(client, conversationId);
  if (!conversation) {
    throw createHttpError(404, 'Conversation not found', { code: 'CONVERSATION_NOT_FOUND' });
  }
  if (!(await LINK_CHECKS[linkField](client, linkId, conversationId))) {
    throw invalidField(linkField, 'This case is not open or does not concern this conversation');
  }

  // One extra row tells whether there is a next page.
  const rows = await findTranscriptMessages(client, conversationId, { cursor, limit: limit + 1 });
  const items = rows.slice(0, limit);
  await auditChange(client, actor, {
    action: 'chat.read',
    entityType: 'conversation',
    entityId: conversationId,
    reason,
    newValues: {
      [linkField]: linkId,
      first_message_id: items[0]?.id ?? null,
      last_message_id: items.at(-1)?.id ?? null,
      message_count: items.length,
    },
  });
  return {
    conversation,
    items,
    next_cursor: rows.length > limit ? items.at(-1).id : null,
  };
};
