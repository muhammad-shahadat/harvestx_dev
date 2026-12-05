// FR-28e, decision 5: the order's buyer decides on an extra quantity beyond the tolerance. Every
// function runs inside the caller's transaction.
//
// Lock order: the order, then the adjustment, then the shipment and the listing. Two decisions on
// one adjustment meet on the order lock; the second finds it decided.
import createHttpError from 'http-errors';
import {
  ADJUSTMENT_NOTIFICATIONS,
  DELIVERY_STAFF_NOTIFICATIONS,
  LOGISTICS_PERMISSION,
  PICKUP_STOCK_REASON,
} from '../config/delivery.js';
import { lockBuyerOrder } from '../models/orderModel.js';
import {
  insertNextSnapshot,
  pointToSnapshot,
  retireCurrentSnapshot,
} from '../models/orderSnapshotModel.js';
import { findAmountDue } from '../models/paymentModel.js';
import {
  decideAdjustment,
  findBuyerAdjustment,
  findBuyerAdjustmentOrderId,
  lockAdjustment,
} from '../models/quantityAdjustmentModel.js';
import { lockOrderShipment } from '../models/shipmentModel.js';
import { takeExcessStock } from '../models/stockReservationModel.js';
import { assertDeliverable, conflict, notifyOrderParties } from './deliveryRules.js';
import { notifyStaff } from './notificationService.js';

const adjustmentNotFound = () =>
  createHttpError(404, 'Quantity adjustment not found', {
    code: 'QUANTITY_ADJUSTMENT_NOT_FOUND',
  });

// FR-40g: the order's buyer only; anyone else, the farmer included, gets 404.
const lockOpenExcess = async (client, buyerId, adjustmentId) => {
  const orderId = await findBuyerAdjustmentOrderId(client, buyerId, adjustmentId);
  if (!orderId) {
    throw adjustmentNotFound();
  }
  const order = await lockBuyerOrder(client, buyerId, orderId);
  const adjustment = order && (await lockAdjustment(client, order.id, adjustmentId));
  if (!adjustment) {
    throw adjustmentNotFound();
  }
  if (adjustment.kind !== 'excess' || adjustment.within_tolerance) {
    throw conflict(
      'QUANTITY_ADJUSTMENT_NOT_DECIDABLE',
      'Only an extra quantity beyond the tolerance waits for the buyer',
    );
  }
  if (adjustment.buyer_decision !== 'pending') {
    throw conflict(
      'QUANTITY_ADJUSTMENT_DECIDED',
      `This adjustment was already ${adjustment.buyer_decision}`,
    );
  }
  return { order, adjustment };
};

const decisionParams = (adjustment, extra = {}) => ({
  adjustment_id: adjustment.id,
  ordered_qty: adjustment.ordered_qty,
  actual_qty: adjustment.actual_qty,
  extra_charge: adjustment.extra_charge,
  ...extra,
});

// FR-28e, decision 5: the order now covers the collected quantity. A new snapshot holds the larger
// total, worked out from the order's own settings; the buyer then pays only the difference, and
// the shipment waits at pickup until that payment succeeds (shipmentService.assertMayLeavePickup).
export const approveExcess = async (client, buyerId, adjustmentId) => {
  const scope = { partyId: buyerId };
  const { order, adjustment } = await lockOpenExcess(client, buyerId, adjustmentId);
  assertDeliverable(order);
  const shipment = await lockOrderShipment(client, scope, order.id);
  if (shipment?.status !== 'picked_up') {
    throw conflict('SHIPMENT_ALREADY_LEFT', 'The ordered quantity is already on its way');
  }

  await decideAdjustment(client, adjustment.id, 'approved');
  await retireCurrentSnapshot(client, scope, order.id);
  const snapshot = await insertNextSnapshot(client, buyerId, order.id, {
    quantity: adjustment.actual_qty,
    unitPrice: null,
    deliveryDate: null,
    createdBy: buyerId,
  });
  // The pickup refused a quantity whose total would not fit, so this is not expected.
  if (!snapshot) {
    throw conflict('ORDER_TOTAL_TOO_LARGE', 'The order would be larger than the system can hold');
  }
  await pointToSnapshot(client, scope, order.id, snapshot.id);
  // The extra goods leave the farm with this order.
  await takeExcessStock(client, scope, order.id, {
    quantity: adjustment.excess_qty,
    reason: PICKUP_STOCK_REASON,
    actorId: buyerId,
  });
  const due = await findAmountDue(client, scope, order.id);
  await notifyOrderParties(
    client,
    order,
    ADJUSTMENT_NOTIFICATIONS.approved,
    decisionParams(adjustment, { amount_due: due.due }),
  );
  return {
    quantity_adjustment: await findBuyerAdjustment(client, buyerId, adjustment.id),
    snapshot_version: snapshot.version,
    amount_due: due.due,
  };
};

// FR-28e: only the ordered quantity ships; the extra goes back to the farmer.
export const declineExcess = async (client, buyerId, adjustmentId) => {
  const { order, adjustment } = await lockOpenExcess(client, buyerId, adjustmentId);
  await decideAdjustment(client, adjustment.id, 'declined');
  await notifyOrderParties(
    client,
    order,
    ADJUSTMENT_NOTIFICATIONS.declined,
    decisionParams(adjustment),
  );
  await notifyStaff(client, LOGISTICS_PERMISSION, {
    type: DELIVERY_STAFF_NOTIFICATIONS.excessDeclined,
    params: decisionParams(adjustment, { order_id: order.id, order_number: order.order_number }),
    entityType: 'order',
    entityId: order.id,
  });
  return { quantity_adjustment: await findBuyerAdjustment(client, buyerId, adjustment.id) };
};
