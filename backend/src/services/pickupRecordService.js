// FR-28a to FR-28f, FR-25c, decision 5: what the operator collected at pickup, and what a
// difference from the order means. Every function runs inside the caller's transaction; the photos
// are uploaded by the controller between transactions.
//
// Lock order, as for every shipment change: the order, then its shipment, then the payment (the
// refund cap) and the listing.
import {
  ADJUSTMENT_NOTIFICATIONS,
  DELIVERY_NOTIFICATIONS,
  PICKUP_STOCK_REASON,
} from '../config/delivery.js';
import { findUploadLimits } from '../models/businessSettingModel.js';
import { STAFF_SCOPE } from '../models/orderModel.js';
import {
  findPartyPickupRecord,
  insertPickupRecord,
  insertPickupRecordAttachment,
} from '../models/pickupRecordModel.js';
import { insertQuantityAdjustment, measurePickup } from '../models/quantityAdjustmentModel.js';
import { findShipmentById } from '../models/shipmentModel.js';
import { consumeOrderReservation, takeExcessStock } from '../models/stockReservationModel.js';
import { compareDecimal } from '../utils/decimalText.js';
import { notifyOrderParties, orderNotFound, refuse } from './deliveryRules.js';
import { notifyUser } from './notificationService.js';
import { createShortageRefund } from './refundService.js';
import {
  assertOnDispatchedRun,
  assertShipmentIn,
  lockShipmentForStaff,
  moveShipment,
  saveAsset,
} from './shipmentService.js';

// The refund's reason, read by the buyer: a stable code the client words.
const SHORTAGE_REFUND_REASON = 'pickup_shortage';

const tooLarge = () =>
  refuse(
    'QUANTITY_TOO_LARGE',
    'This quantity would make the order larger than the system can hold',
    'actual_quantity',
  );

// FR-28a: collecting is the first thing the partner does on a run that has left.
const lockForPickup = async (client, shipmentId) => {
  const locked = await lockShipmentForStaff(client, shipmentId);
  assertOnDispatchedRun(locked);
  assertShipmentIn(locked.shipment, ['scheduled']);
  return locked;
};

// Run before uploading, so a request that is bound to fail does not upload anything.
export const preparePickupRecord = async (client, shipmentId) => {
  await lockForPickup(client, shipmentId);
  return findUploadLimits(client);
};

const notifyAdjustment = async (client, order, adjustment) => {
  const params = {
    adjustment_id: adjustment.id,
    kind: adjustment.kind,
    ordered_qty: adjustment.ordered_qty,
    actual_qty: adjustment.actual_qty,
    within_tolerance: adjustment.within_tolerance,
    price_adjustment: adjustment.price_adjustment,
  };
  if (adjustment.buyer_decision !== 'pending') {
    await notifyOrderParties(client, order, ADJUSTMENT_NOTIFICATIONS.recorded, params);
    return;
  }
  // FR-28e: the buyer decides; the farmer only hears that a decision is awaited.
  await notifyUser(client, {
    userId: order.buyer_id,
    type: ADJUSTMENT_NOTIFICATIONS.decisionNeeded,
    params: {
      order_id: order.id,
      order_number: order.order_number,
      ...params,
      extra_charge: adjustment.extra_charge,
    },
    entityType: 'order',
    entityId: order.id,
  });
  await notifyUser(client, {
    userId: order.farmer_id,
    type: ADJUSTMENT_NOTIFICATIONS.recorded,
    params: { order_id: order.id, order_number: order.order_number, ...params },
    entityType: 'order',
    entityId: order.id,
  });
};

// FR-28d to FR-28f. Inside the tolerance of the order's own snapshot the order stands as agreed:
// a small shortage is not refunded, and a small excess ships at no charge. Beyond it, a shortage
// is refunded (a `requested` refund within the payment's cap, FR-25c) and an excess waits for the
// buyer, who may pay the difference (decision 5).
const recordAdjustment = async (client, actor, order, record, measured) => {
  const beyond = !measured.within_tolerance;
  let refund = null;
  let priceAdjustment = '0';
  if (measured.kind === 'shortage' && beyond && compareDecimal(measured.shortage_value, '0') > 0) {
    priceAdjustment = `-${measured.shortage_value}`;
    refund = await createShortageRefund(client, actor, order, {
      amount: measured.shortage_value,
      reason: SHORTAGE_REFUND_REASON,
    });
  }
  const awaitsBuyer = measured.kind === 'excess' && beyond;
  if (measured.kind === 'excess' && !beyond) {
    await takeExcessStock(client, STAFF_SCOPE, order.id, {
      quantity: measured.excess_qty,
      reason: PICKUP_STOCK_REASON,
      actorId: actor.actorId,
    });
  }
  const adjustment = await insertQuantityAdjustment(client, {
    orderId: order.id,
    pickupRecordId: record.id,
    orderedQty: measured.ordered_qty,
    actualQty: measured.actual_qty,
    kind: measured.kind,
    withinTolerance: measured.within_tolerance,
    extraCharge: awaitsBuyer ? measured.extra_charge : null,
    buyerDecision: awaitsBuyer ? 'pending' : null,
    priceAdjustment,
    refundId: refund?.id ?? null,
  });
  await notifyAdjustment(client, order, adjustment);
  return { ...adjustment, refund_amount: refund?.amount ?? null };
};

// FR-28a to FR-28c. `assets` are the handover photos, already uploaded.
export const recordPickup = async (client, actor, shipmentId, data, assets) => {
  const locked = await lockForPickup(client, shipmentId);
  const { order, shipment } = locked;

  const measured = await measurePickup(client, order.id, data.actualQuantity);
  if (measured.kind === 'excess' && !measured.within_tolerance && !measured.fits) {
    throw tooLarge();
  }
  const record = await insertPickupRecord(client, {
    shipmentId: shipment.id,
    orderId: order.id,
    pickedUpAt: data.pickedUpAt,
    packageCount: data.packageCount,
    actualQuantity: data.actualQuantity,
    operatorGrade: data.operatorGrade,
    farmerAcknowledged: data.farmerAcknowledged,
    recordedBy: actor.actorId,
  });
  if (!record) {
    throw tooLarge();
  }
  for (const asset of assets) {
    await insertPickupRecordAttachment(client, record.id, await saveAsset(client, actor, asset));
  }

  // Payment consumed the hold already; one still active is the buyer's from now on all the same.
  await consumeOrderReservation(client, STAFF_SCOPE, order.id);
  await moveShipment(client, actor, locked, 'picked_up', { reason: null, notes: data.notes });
  await notifyOrderParties(client, order, DELIVERY_NOTIFICATIONS.picked_up, {
    actual_quantity: record.actual_quantity,
    package_count: record.package_count,
    operator_grade: record.operator_grade,
  });
  const adjustment = measured.kind
    ? await recordAdjustment(client, actor, order, record, measured)
    : null;
  return {
    pickup_record: { ...record, evidence_count: assets.length },
    quantity_adjustment: adjustment,
    shipment: await findShipmentById(client, shipment.id),
  };
};

// FR-28a to FR-28c, FR-40g: either party of the order; anyone else gets 404. Before pickup the
// record is null.
export const getPartyPickupRecord = async (client, userId, orderId) => {
  const row = await findPartyPickupRecord(client, userId, orderId);
  if (!row) {
    throw orderNotFound();
  }
  return {
    order_id: row.order_id,
    order_number: row.order_number,
    my_role: row.my_role,
    unit_code: row.unit_code,
    quantity_tolerance_pct: row.quantity_tolerance_pct,
    pickup_record: row.pickup_record_id
      ? {
          id: row.pickup_record_id,
          picked_up_at: row.picked_up_at,
          package_count: row.package_count,
          actual_quantity: row.actual_quantity,
          actual_kg: row.actual_kg,
          operator_grade: row.operator_grade,
          farmer_acknowledged: row.farmer_acknowledged,
        }
      : null,
    quantity_adjustment: row.adjustment_id
      ? {
          id: row.adjustment_id,
          kind: row.kind,
          ordered_qty: row.ordered_qty,
          actual_qty: row.actual_qty,
          within_tolerance: row.within_tolerance,
          extra_charge: row.extra_charge,
          buyer_decision: row.buyer_decision,
          price_adjustment: row.price_adjustment,
          created_at: row.adjustment_created_at,
          updated_at: row.adjustment_updated_at,
        }
      : null,
  };
};
