// FR-30c to FR-30h, FR-31d, FR-31g, FR-36h, FR-37a: complaints, their evidence and responses, and
// the administrator's resolution. Every function runs inside the caller's transaction; photos are
// uploaded by the controller between transactions. Complaint fields are not masked (FR-14f).
//
// Lock order: the order, the complaint, then the payment, refund and settlement.
import createHttpError from 'http-errors';
import {
  COMPLAINT_NOTIFICATIONS,
  COMPLAINT_STAFF_PERMISSION,
  OUTCOMES_WITH_AMOUNT,
} from '../config/complaints.js';
import { insertPrivateAttachment } from '../models/attachmentModel.js';
import { findUploadLimits } from '../models/businessSettingModel.js';
import {
  findComplaintEvidence,
  findComplaintOrderId,
  findComplaintResponses,
  findEvidenceFile,
  findPartyComplaint,
  findStaffComplaint,
  insertComplaint,
  insertComplaintAttachment,
  insertComplaintResponse,
  lockComplaint,
  markComplaintResolved,
  markFarmerResponded,
} from '../models/complaintModel.js';
import {
  STAFF_SCOPE,
  completeComplainedOrder,
  lockBuyerOrder,
  lockOrderInScope,
  markOrderComplained,
} from '../models/orderModel.js';
import { insertStatusChange } from '../models/orderStatusHistoryModel.js';
import { findRefundablePayments } from '../models/paymentModel.js';
import { splitFullRefund } from '../models/refundModel.js';
import { findCurrentSettlement, findFarmerShare } from '../models/settlementModel.js';
import { compareDecimal } from '../utils/decimalText.js';
import { formatOfMimeType } from '../utils/imageType.js';
import { assertInspectionOpen, openSettlement } from './acceptanceService.js';
import { auditChange } from './auditService.js';
import { conflict, notifyOrderParties, orderNotFound, refuse } from './deliveryRules.js';
import { notifyStaff, notifyUser } from './notificationService.js';
import { createComplaintRefund } from './refundService.js';
import { createSignedImageUrl } from './uploadService.js';

const complaintNotFound = () =>
  createHttpError(404, 'Complaint not found', { code: 'COMPLAINT_NOT_FOUND' });

const complaintParams = (order, complaintId, extra = {}) => ({
  complaint_id: complaintId,
  order_id: order.id,
  order_number: order.order_number,
  ...extra,
});

const saveEvidence = async (client, uploadedBy, assets, target) => {
  for (const asset of assets) {
    const attachmentId = await insertPrivateAttachment(client, {
      storageKey: asset.storageKey,
      mimeType: asset.mimeType,
      byteSize: asset.byteSize,
      uploadedBy,
    });
    await insertComplaintAttachment(client, { ...target, attachmentId });
  }
};

// `scope` is { partyId } for a party route and STAFF_SCOPE for the `refunds` route (FR-40g).
export const getComplaint = async (client, scope, complaintId) => {
  const complaint = scope.partyId
    ? await findPartyComplaint(client, scope.partyId, complaintId)
    : await findStaffComplaint(client, complaintId);
  if (!complaint) {
    throw complaintNotFound();
  }
  const responses = await findComplaintResponses(client, scope, complaintId);
  const evidence = await findComplaintEvidence(client, scope, complaintId);
  return { ...complaint, responses, evidence };
};

// FR-30c, FR-40d: a short-lived link, only after the file was found for this caller.
export const getEvidenceLink = async (client, scope, complaintId, attachmentId) => {
  const file = await findEvidenceFile(client, scope, complaintId, attachmentId);
  if (!file) {
    throw createHttpError(404, 'Evidence not found', { code: 'EVIDENCE_NOT_FOUND' });
  }
  return createSignedImageUrl(file.storage_key, formatOfMimeType(file.mime_type));
};

const lockForComplaint = async (client, buyerId, orderId) => {
  const order = await lockBuyerOrder(client, buyerId, orderId);
  if (!order) {
    throw orderNotFound();
  }
  assertInspectionOpen(order);
  return order;
};

// Run before uploading, so a request that is bound to fail does not upload anything.
export const prepareComplaint = async (client, buyerId, orderId) => {
  await lockForComplaint(client, buyerId, orderId);
  return findUploadLimits(client);
};

// FR-30c, FR-30h: within the inspection period only. The open complaint keeps the delivery from
// being accepted, so no settlement exists until it is resolved.
export const raiseComplaint = async (client, buyerId, orderId, data, assets) => {
  const order = await lockForComplaint(client, buyerId, orderId);
  const id = await insertComplaint(client, buyerId, order.id, data);
  if (!id) {
    throw refuse(
      'AFFECTED_QUANTITY_TOO_LARGE',
      'The affected quantity is larger than the order',
      'affected_quantity',
    );
  }
  await saveEvidence(client, buyerId, assets, { complaintId: id });
  await markOrderComplained(client, buyerId, order.id);
  await insertStatusChange(client, {
    orderId: order.id,
    kind: 'acceptance',
    from: 'pending',
    to: 'complained',
    actorType: 'user',
    actorId: buyerId,
    reason: data.type,
  });
  const notice = {
    type: COMPLAINT_NOTIFICATIONS.created,
    params: complaintParams(order, id, { type: data.type }),
    entityType: 'complaint',
    entityId: id,
  };
  await notifyUser(client, { ...notice, userId: order.farmer_id });
  await notifyStaff(client, COMPLAINT_STAFF_PERMISSION, notice);
  return getComplaint(client, { partyId: buyerId }, id);
};

const lockOpenComplaint = async (client, scope, complaintId) => {
  const orderId = await findComplaintOrderId(client, scope, complaintId);
  if (!orderId) {
    throw complaintNotFound();
  }
  const order = await lockOrderInScope(client, scope, orderId);
  const complaint = order && (await lockComplaint(client, order.id, complaintId));
  if (!complaint) {
    throw complaintNotFound();
  }
  if (complaint.status === 'resolved') {
    throw conflict('COMPLAINT_ALREADY_RESOLVED', 'This complaint was already resolved');
  }
  return { order, complaint };
};

export const prepareResponse = async (client, scope, complaintId) => {
  await lockOpenComplaint(client, scope, complaintId);
  return findUploadLimits(client);
};

// FR-30e: a party answers as who they are on the order, whatever their current role or account
// status (FR-2f, decision 19); an administrator answers through the staff scope.
export const addResponse = async (client, userId, scope, complaintId, { body }, assets) => {
  const { order, complaint } = await lockOpenComplaint(client, scope, complaintId);
  let authorRole = 'admin';
  if (scope.partyId) {
    authorRole = order.buyer_id === userId ? 'buyer' : 'farmer';
  }
  const response = await insertComplaintResponse(client, {
    complaintId: complaint.id,
    authorId: userId,
    authorRole,
    body,
  });
  await saveEvidence(client, userId, assets, { responseId: response.id });
  if (authorRole === 'farmer') {
    await markFarmerResponded(client, complaint.id);
  }
  for (const recipient of [order.buyer_id, order.farmer_id].filter((id) => id !== userId)) {
    await notifyUser(client, {
      userId: recipient,
      type: COMPLAINT_NOTIFICATIONS.responded,
      params: complaintParams(order, complaint.id, { author_role: authorRole }),
      entityType: 'complaint',
      entityId: complaint.id,
    });
  }
  return { ...response, evidence_count: assets.length };
};

const aboveShare = (available) =>
  refuse(
    'AMOUNT_ABOVE_FARMER_SHARE',
    `At most ${available} can still be taken from the farmer's share of this order`,
    'amount',
  );

// The refunds an outcome creates, all `requested`: they are approved and paid back through the
// refund routes (FR-25d).
const refundsFor = async (client, actor, order, complaintId, data, available) => {
  if (!['partial_refund', 'full_refund'].includes(data.outcome)) {
    return [];
  }
  const payments = await findRefundablePayments(client, order.id, { keptOnly: true });
  const refundable = payments.filter((payment) => compareDecimal(payment.refundable, '0') > 0);
  if (refundable.length === 0) {
    throw conflict('PAYMENT_NOT_REFUNDABLE', 'This order holds nothing left to refund');
  }
  let parts;
  if (data.outcome === 'full_refund') {
    parts = await splitFullRefund(client, refundable, available);
  } else {
    const affects = data.affectsProductValue ?? true;
    if (affects && compareDecimal(data.amount, available) > 0) {
      throw aboveShare(available);
    }
    parts = [
      { payment_id: refundable[0].id, amount: data.amount, affects_product_value: affects },
    ];
  }
  const created = [];
  // One after another on this client; each part fits what its payment still holds.
  for (const part of parts) {
    const payment = refundable.find((row) => row.id === part.payment_id);
    const id = await createComplaintRefund(client, actor, order, payment, {
      complaintId,
      amount: part.amount,
      affectsProductValue: part.affects_product_value,
      reason: data.reason,
    });
    created.push({ id, amount: part.amount, affects_product_value: part.affects_product_value });
  }
  return created;
};

const assertOutcomeFields = ({ outcome, amount, affectsProductValue }) => {
  const needsAmount = OUTCOMES_WITH_AMOUNT.includes(outcome);
  if (needsAmount && !amount) {
    throw refuse('AMOUNT_REQUIRED', `The outcome ${outcome} needs an amount`, 'amount');
  }
  if (!needsAmount && amount) {
    throw refuse('AMOUNT_NOT_ALLOWED', `The outcome ${outcome} takes no amount`, 'amount');
  }
  if (outcome !== 'partial_refund' && affectsProductValue !== undefined) {
    throw refuse(
      'AFFECTS_PRODUCT_VALUE_NOT_ALLOWED',
      'Only a partial refund takes affects_product_value',
      'affects_product_value',
    );
  }
};

// FR-30f, FR-30h, FR-31g, FR-36h: recorded once with outcome and reason. The order completes and
// its first statement is written; a refund of product value holds it until paid back. An
// `adjustment` lowers only what the farmer is owed.
export const resolveComplaint = async (client, actor, complaintId, data) => {
  assertOutcomeFields(data);
  const { order, complaint } = await lockOpenComplaint(client, STAFF_SCOPE, complaintId);
  const available = await findFarmerShare(client, order.id);
  if (data.outcome === 'adjustment' && compareDecimal(data.amount, available) > 0) {
    throw aboveShare(available);
  }
  const refunds = await refundsFor(client, actor, order, complaint.id, data, available);
  await markComplaintResolved(client, complaint.id, {
    outcome: data.outcome,
    reason: data.reason,
    refundId: refunds[0]?.id ?? null,
    resolvedBy: actor.actorId,
  });
  if (await completeComplainedOrder(client, order.id)) {
    await insertStatusChange(client, {
      orderId: order.id,
      kind: 'order',
      from: 'confirmed',
      to: 'completed',
      actorType: 'user',
      actorId: actor.actorId,
      reason: 'complaint_resolved',
    });
    await openSettlement(client, order.id, {
      adjustment: data.outcome === 'adjustment' ? data.amount : '0',
    });
  }
  const settlement = await findCurrentSettlement(client, order.id);
  await auditChange(client, actor, {
    action: 'complaint.resolve',
    entityType: 'complaint',
    entityId: complaint.id,
    reason: data.reason,
    oldValues: { status: complaint.status },
    newValues: {
      status: 'resolved',
      resolution: data.outcome,
      amount: data.amount ?? null,
      refunds,
      settlement_id: settlement?.id ?? null,
      net_payable: settlement?.net_payable ?? null,
    },
  });
  await notifyOrderParties(client, order, COMPLAINT_NOTIFICATIONS.resolved, {
    complaint_id: complaint.id,
    resolution: data.outcome,
  });
  return {
    complaint: await getComplaint(client, STAFF_SCOPE, complaint.id),
    refunds,
    settlement,
  };
};
