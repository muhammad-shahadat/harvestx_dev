// FR-22d to FR-22f, FR-29, FR-30a, FR-30g: shipment status, failed attempts and proof of receipt.
// Every function runs inside the caller's transaction.
//
// Every change locks the order, then its shipment, and checks the order's own status: a cancelled
// order keeps its shipment row (deliveryRules.assertDeliverable).
import { randomInt } from 'node:crypto';
import createHttpError from 'http-errors';
import {
  CONFIRMATION_CODE_DIGITS,
  DELIVERY_NOTIFICATIONS,
  DELIVERY_STAFF_NOTIFICATIONS,
  EXCEPTION_CANCEL_REASON,
  LOGISTICS_PERMISSION,
  ON_THE_WAY_STATUSES,
  STATUS_TRANSITIONS,
} from '../config/delivery.js';
import { insertPrivateAttachment } from '../models/attachmentModel.js';
import { findUploadLimits } from '../models/businessSettingModel.js';
import { lockDeliveryRun, setDeliveryRunStatus } from '../models/deliveryRunModel.js';
import {
  STAFF_SCOPE,
  lockBuyerOrder,
  lockOrderInScope,
  markOrderDelivered,
  setOrderDeliveryStatus,
} from '../models/orderModel.js';
import { findAmountDue } from '../models/paymentModel.js';
import { findPickupRecordAttachments } from '../models/pickupRecordModel.js';
import { findExcessDecision } from '../models/quantityAdjustmentModel.js';
import {
  countFailedDelivery,
  findDeliveryAttempts,
  findPartyShipment,
  findPartyShipmentEvents,
  findReceiptProofs,
  findShipmentById,
  findShipmentEvents,
  findShipmentOrderId,
  findShipmentPickupRecord,
  findShipmentRef,
  hasReceiptProof,
  insertDeliveryAttempt,
  insertReceiptProof,
  insertShipmentEvent,
  lockOrderShipment,
  matchesConfirmationCode,
  resetFailedAttempts,
  setConfirmationCodeHash,
  setShipmentStatus,
} from '../models/shipmentModel.js';
import { formatOfMimeType } from '../utils/imageType.js';
import { hashToken } from '../utils/tokens.js';
import {
  assertDeliverable,
  conflict,
  notifyOrderParties,
  orderNotFound,
  recordDeliveryStatus,
  refuse,
} from './deliveryRules.js';
import { lockOrderWithPool } from './aggregationService.js';
import { auditChange } from './auditService.js';
import { cancelPaidOrderAsStaff } from './cancellationRequestService.js';
import { notifyStaff } from './notificationService.js';
import { maskOrderReason } from './orderNoteService.js';
import { createSignedImageUrl } from './uploadService.js';

const shipmentNotFound = () =>
  createHttpError(404, 'Shipment not found', { code: 'SHIPMENT_NOT_FOUND' });

// The code alone would give the same hash on every shipment.
const hashCode = (shipmentId, code) => hashToken(`${shipmentId}:${code}`);

// Staff only (the routes require `logistics`).
export const lockShipmentForStaff = async (client, shipmentId) => {
  const orderId = await findShipmentOrderId(client, shipmentId);
  if (!orderId) {
    throw shipmentNotFound();
  }
  const order = await lockOrderInScope(client, STAFF_SCOPE, orderId);
  const shipment = await lockOrderShipment(client, STAFF_SCOPE, orderId);
  return { order, shipment };
};

// The partner acts only on a run that has left, for an order that is still wanted.
export const assertOnDispatchedRun = ({ order, shipment }) => {
  assertDeliverable(order);
  if (shipment.run_status !== 'dispatched') {
    throw conflict('DELIVERY_RUN_NOT_DISPATCHED', 'This shipment is not on a dispatched run');
  }
};

export const assertShipmentIn = (shipment, statuses) => {
  if (!statuses.includes(shipment.status)) {
    throw conflict('INVALID_SHIPMENT_STATUS', `This shipment is ${shipment.status}`);
  }
};

// FR-28e, decision 5: goods collected with an excess beyond tolerance wait at pickup until the
// buyer declines it, or approves it and has paid the difference. Reporting a problem
// (delivery_exception) stays open. Call with the order and shipment locked.
export const assertMayLeavePickup = async (client, { order, shipment }) => {
  if (shipment.status !== 'picked_up') {
    return;
  }
  const decision = await findExcessDecision(client, order.id);
  if (decision === 'pending') {
    throw conflict(
      'EXCESS_DECISION_PENDING',
      'The buyer has not decided yet whether to take the extra quantity',
    );
  }
  if (decision === 'approved' && (await findAmountDue(client, STAFF_SCOPE, order.id)).is_due) {
    throw conflict(
      'EXTRA_PAYMENT_PENDING',
      'The buyer has not paid for the extra quantity yet',
    );
  }
};

// Moves the shipment, mirrors it on the order (FR-21b) and writes the timeline and history.
export const moveShipment = async (
  client,
  actor,
  { order, shipment },
  to,
  { reason, notes = null },
) => {
  if (shipment.status !== to) {
    await setShipmentStatus(client, shipment.id, { from: shipment.status, to });
  }
  await insertShipmentEvent(client, {
    shipmentId: shipment.id,
    status: to,
    reason,
    notes,
    recordedBy: actor.actorId,
  });
  let inspectionEndsAt = null;
  if (order.delivery_status !== to) {
    if (to === 'delivered') {
      inspectionEndsAt = await markOrderDelivered(client, order.id);
      await recordDeliveryStatus(client, order.id, {
        kind: 'acceptance',
        from: 'not_applicable',
        to: 'pending',
        actorId: actor.actorId,
      });
    } else {
      await setOrderDeliveryStatus(client, STAFF_SCOPE, order.id, {
        from: order.delivery_status,
        to,
      });
    }
    await recordDeliveryStatus(client, order.id, {
      from: order.delivery_status,
      to,
      actorId: actor.actorId,
    });
  }
  // The caller may move the same shipment again in this transaction.
  shipment.status = to;
  order.delivery_status = to;
  return inspectionEndsAt;
};

export const tellStaffOfException = (client, { order, shipment }) =>
  notifyStaff(client, LOGISTICS_PERMISSION, {
    type: DELIVERY_STAFF_NOTIFICATIONS.exception,
    params: { shipment_id: shipment.id, order_id: order.id, order_number: order.order_number },
    entityType: 'shipment',
    entityId: shipment.id,
  });

// FR-22d to FR-22f, with the order and shipment locked. Both parties read the reason, so contact
// details in it are hidden (FR-14, FR-29c).
const recordAttempt = async (client, actor, locked, attempt) => {
  const { order, shipment } = locked;
  const isDelivery = attempt.kind === 'delivery';
  assertShipmentIn(shipment, isDelivery ? ON_THE_WAY_STATUSES : ['scheduled']);

  const limitReached = isDelivery
    ? (await countFailedDelivery(client, shipment.id)).limit_reached
    : false;
  // At the maximum an administrator decides what happens next, so there is no new time yet.
  if (!limitReached && !attempt.rescheduledTo) {
    throw refuse('RESCHEDULE_REQUIRED', 'Say when the next attempt is', 'rescheduled_to');
  }
  const rescheduledTo = limitReached ? null : attempt.rescheduledTo;
  const masked = await maskOrderReason(client, actor.actorId, order.id, attempt.reason);
  const saved = await insertDeliveryAttempt(client, {
    shipmentId: shipment.id,
    kind: attempt.kind,
    reason: masked.text,
    evidenceAttachmentId: attempt.evidenceAttachmentId ?? null,
    rescheduledTo,
    recordedBy: actor.actorId,
  });
  const event = { reason: masked.text, notes: attempt.notes };
  if (isDelivery) {
    await moveShipment(client, actor, locked, 'delivery_attempted', event);
  } else {
    // Nothing was collected, so neither the shipment nor the order moves; only the timeline grows.
    await insertShipmentEvent(client, {
      ...event,
      shipmentId: shipment.id,
      status: shipment.status,
      recordedBy: actor.actorId,
    });
  }
  await notifyOrderParties(
    client,
    order,
    isDelivery ? DELIVERY_NOTIFICATIONS.delivery_attempted : DELIVERY_NOTIFICATIONS.pickupFailed,
    { reason: masked.text, rescheduled_to: saved.rescheduled_to },
  );
  if (limitReached) {
    await moveShipment(client, actor, locked, 'delivery_exception', {
      reason: 'max_failed_delivery_attempts',
    });
    await notifyOrderParties(client, order, DELIVERY_NOTIFICATIONS.delivery_exception, {
      reason: 'max_failed_delivery_attempts',
    });
    await tellStaffOfException(client, locked);
  }
  return { attempt: saved, wasMasked: masked.wasMasked };
};

// FR-29a, FR-29b, FR-29e, FR-30a. A failed delivery reported here counts like any other, so the
// maximum cannot be walked around.
export const updateShipmentStatus = async (client, actor, shipmentId, update) => {
  const locked = await lockShipmentForStaff(client, shipmentId);
  assertOnDispatchedRun(locked);
  const { order, shipment } = locked;
  assertShipmentIn(shipment, STATUS_TRANSITIONS[update.status]);
  if (update.status !== 'delivery_exception') {
    await assertMayLeavePickup(client, locked);
  }

  let wasMasked = false;
  if (update.status === 'delivery_attempted') {
    ({ wasMasked } = await recordAttempt(client, actor, locked, {
      kind: 'delivery',
      reason: update.reason,
      notes: update.notes,
      rescheduledTo: update.rescheduledTo,
    }));
  } else {
    if (update.status === 'delivered' && !(await hasReceiptProof(client, shipment.id))) {
      throw conflict('RECEIPT_PROOF_REQUIRED', 'Record the proof of receipt first');
    }
    const masked = await maskOrderReason(client, actor.actorId, order.id, update.reason);
    wasMasked = masked.wasMasked;
    const inspectionEndsAt = await moveShipment(client, actor, locked, update.status, {
      reason: masked.text,
      notes: update.notes,
    });
    await notifyOrderParties(client, order, DELIVERY_NOTIFICATIONS[update.status], {
      reason: masked.text,
      inspection_ends_at: inspectionEndsAt,
    });
    if (update.status === 'delivery_exception') {
      await tellStaffOfException(client, locked);
    }
  }
  return { shipment: await findShipmentById(client, shipment.id), wasMasked };
};

// Run before uploading, so a request that is bound to fail does not upload anything.
export const prepareFailedAttempt = async (client, shipmentId, { kind }) => {
  const locked = await lockShipmentForStaff(client, shipmentId);
  assertOnDispatchedRun(locked);
  assertShipmentIn(locked.shipment, kind === 'delivery' ? ON_THE_WAY_STATUSES : ['scheduled']);
  if (kind === 'delivery') {
    await assertMayLeavePickup(client, locked);
  }
  return findUploadLimits(client);
};

export const saveAsset = async (client, actor, asset) =>
  asset ? insertPrivateAttachment(client, { ...asset, uploadedBy: actor.actorId }) : null;

export const recordFailedAttempt = async (client, actor, shipmentId, attempt, asset) => {
  const locked = await lockShipmentForStaff(client, shipmentId);
  assertOnDispatchedRun(locked);
  if (attempt.kind === 'delivery') {
    await assertMayLeavePickup(client, locked);
  }
  const { attempt: saved, wasMasked } = await recordAttempt(client, actor, locked, {
    ...attempt,
    evidenceAttachmentId: await saveAsset(client, actor, asset),
  });
  return {
    attempt: saved,
    shipment: await findShipmentById(client, locked.shipment.id),
    wasMasked,
  };
};

// FR-29d: the proof must fit the shipment as it is now.
const lockForProof = async (client, shipmentId, { method, code }) => {
  const locked = await lockShipmentForStaff(client, shipmentId);
  assertOnDispatchedRun(locked);
  assertShipmentIn(locked.shipment, ON_THE_WAY_STATUSES);
  if (
    method === 'confirmation_code' &&
    !(await matchesConfirmationCode(client, locked.shipment.id, hashCode(locked.shipment.id, code)))
  ) {
    throw refuse('INVALID_CONFIRMATION_CODE', 'This is not the code in the buyer account', 'code');
  }
  return locked;
};

export const prepareReceiptProof = async (client, shipmentId, proof) => {
  await lockForProof(client, shipmentId, proof);
  return findUploadLimits(client);
};

export const recordReceiptProof = async (client, actor, shipmentId, proof, asset) => {
  const { shipment } = await lockForProof(client, shipmentId, proof);
  return insertReceiptProof(client, {
    shipmentId: shipment.id,
    method: proof.method,
    attachmentId: await saveAsset(client, actor, asset),
    recordedBy: actor.actorId,
  });
};

// FR-29d: the buyer shows this code at the door. Only its hash is kept, so it is answered once
// and a new call replaces it.
export const issueReceiptCode = async (client, buyerId, orderId) => {
  const order = await lockBuyerOrder(client, buyerId, orderId);
  if (!order) {
    throw orderNotFound();
  }
  assertDeliverable(order);
  const shipment = await lockOrderShipment(client, { partyId: buyerId }, order.id);
  if (!shipment) {
    throw conflict('NO_SHIPMENT', 'This order has no shipment yet');
  }
  if (shipment.status === 'delivered') {
    throw conflict('ALREADY_DELIVERED', 'This order was already delivered');
  }
  const code = String(randomInt(10 ** CONFIRMATION_CODE_DIGITS)).padStart(
    CONFIRMATION_CODE_DIGITS,
    '0',
  );
  await setConfirmationCodeHash(client, buyerId, shipment.id, hashCode(shipment.id, code));
  return { order_id: order.id, shipment_id: shipment.id, code };
};

// FR-26d, FR-29c: the buyer sees the delivery window, the farmer the pickup window.
export const getPartyShipment = async (client, userId, orderId) => {
  const row = await findPartyShipment(client, userId, orderId);
  if (!row) {
    throw orderNotFound();
  }
  const side = row.my_role === 'buyer' ? 'delivery' : 'pickup';
  return {
    order_id: row.order_id,
    order_number: row.order_number,
    my_role: row.my_role,
    order_status: row.order_status,
    delivery_status: row.delivery_status,
    acceptance_status: row.acceptance_status,
    inspection_ends_at: row.inspection_ends_at,
    schedule: row.has_delivery_plan
      ? {
          [`${side}_window_start`]: row[`${side}_window_start`],
          [`${side}_window_end`]: row[`${side}_window_end`],
        }
      : null,
    shipment: row.shipment_id
      ? {
          id: row.shipment_id,
          status: row.shipment_status,
          failed_attempts: row.failed_attempts,
          scheduled_at: row.scheduled_at,
          delivered_at: row.delivered_at,
        }
      : null,
    events: await findPartyShipmentEvents(client, userId, orderId),
  };
};

// FR-40d: evidence and proofs are private; staff who may see the shipment get a short-lived link.
export const withFileLink = ({ storage_key: storageKey, mime_type: mimeType, ...row }) => ({
  ...row,
  file: storageKey ? createSignedImageUrl(storageKey, formatOfMimeType(mimeType)) : null,
});

export const getShipmentForStaff = async (client, shipmentId) => {
  const shipment = await findShipmentById(client, shipmentId);
  if (!shipment) {
    throw shipmentNotFound();
  }
  const events = await findShipmentEvents(client, shipmentId);
  const attempts = await findDeliveryAttempts(client, shipmentId);
  const pickupRecord = await findShipmentPickupRecord(client, shipmentId);
  const proofs = await findReceiptProofs(client, shipmentId);
  return {
    ...shipment,
    events,
    delivery_attempts: attempts.map(withFileLink),
    pickup_record: pickupRecord && {
      ...pickupRecord,
      evidence: (await findPickupRecordAttachments(client, pickupRecord.id)).map(withFileLink),
    },
    receipt_proofs: proofs.map(withFileLink),
  };
};

// --- Delivery exception (FR-22c, FR-22e, FR-29a) ---------------------------------------------------

// Lock order: the run, then the order after its aggregation pool (a cancellation leaves the pool),
// then the shipment. The run is read first without a lock; a shipment past `scheduled` never
// changes run, and the status is checked again under the locks.
const lockShipmentForResolution = async (client, shipmentId) => {
  const ref = await findShipmentRef(client, shipmentId);
  if (!ref) {
    throw shipmentNotFound();
  }
  const run = ref.run_id ? await lockDeliveryRun(client, ref.run_id) : null;
  const order = await lockOrderWithPool(client, STAFF_SCOPE, ref.order_id, () =>
    lockOrderInScope(client, STAFF_SCOPE, ref.order_id),
  );
  const shipment = await lockOrderShipment(client, STAFF_SCOPE, ref.order_id);
  return { run, order, shipment };
};

// FR-22e: another round of delivery attempts, with the goods still with the partner. A completed
// run has no shipment left that needs the partner; this one needs it again, so its run reopens.
const rescheduleShipment = async (client, actor, locked, { rescheduledTo, reason, notes }) => {
  const { run, order, shipment } = locked;
  const masked = await maskOrderReason(client, actor.actorId, order.id, reason);
  await resetFailedAttempts(client, shipment.id);
  const reopened =
    run?.status === 'completed' &&
    (await setDeliveryRunStatus(client, run.id, { from: 'completed', to: 'dispatched' }));
  await moveShipment(client, actor, locked, 'in_transit', { reason: masked.text, notes });
  await notifyOrderParties(client, order, DELIVERY_NOTIFICATIONS.rescheduled, {
    reason: masked.text,
    rescheduled_to: rescheduledTo,
  });
  await auditChange(client, actor, {
    action: 'shipment.reschedule',
    entityType: 'shipment',
    entityId: shipment.id,
    reason: masked.text,
    oldValues: { status: 'delivery_exception', failed_attempts: shipment.failed_attempts },
    newValues: {
      status: 'in_transit',
      failed_attempts: 0,
      rescheduled_to: rescheduledTo,
      run_reopened: reopened,
    },
  });
  return masked.wasMasked;
};

// FR-22c, FR-25a, decision 14: the order ends with the refund the administrator entered, through
// the same path as any staff cancellation of a paid order. The goods are on the way, so they do
// not go back on the listing; operations are told to return them (cancellationRequestService).
const cancelExceptionOrder = async (client, actor, locked, data) => {
  const { order, shipment } = locked;
  await cancelPaidOrderAsStaff(client, actor, order, {
    reason: data.reason,
    refundAmount: data.refundAmount,
    affectsProductValue: data.affectsProductValue,
  });
  await insertShipmentEvent(client, {
    shipmentId: shipment.id,
    status: shipment.status,
    reason: EXCEPTION_CANCEL_REASON,
    notes: data.notes,
    recordedBy: actor.actorId,
  });
};

// FR-22c, FR-22e, FR-29a: an administrator holding `logistics` decides a shipment in exception.
export const resolveShipmentException = async (client, actor, shipmentId, data) => {
  const locked = await lockShipmentForResolution(client, shipmentId);
  if (!locked.order || !locked.shipment) {
    throw shipmentNotFound();
  }
  assertShipmentIn(locked.shipment, ['delivery_exception']);
  assertDeliverable(locked.order);

  let wasMasked = false;
  if (data.resolution === 'reschedule') {
    wasMasked = await rescheduleShipment(client, actor, locked, data);
  } else {
    await cancelExceptionOrder(client, actor, locked, data);
  }
  return { shipment: await findShipmentById(client, locked.shipment.id), wasMasked };
};
