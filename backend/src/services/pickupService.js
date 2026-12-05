// FR-27c to FR-27e, FR-14f, decision 19: the order's farmer prepares the pickup, whatever their
// current role. Every function runs inside the caller's transaction.
import createHttpError from 'http-errors';
import {
  BEFORE_PICKUP_DELIVERY_STATUSES,
  DELIVERY_NOTIFICATIONS,
  DELIVERY_STAFF_NOTIFICATIONS,
  LOGISTICS_PERMISSION,
  PREPARABLE_ORDER_STATUSES,
} from '../config/delivery.js';
import {
  findFarmerOrderRef,
  findOrderRef,
  lockFarmerOrder,
  setOrderDeliveryStatus,
} from '../models/orderModel.js';
import {
  findFarmerPickupPreparation,
  findPickupPreparationForStaff,
  markPickupReady,
  upsertPickupPreparation,
} from '../models/pickupPreparationModel.js';
import { assertDeliverable, conflict, orderNotFound, recordDeliveryStatus } from './deliveryRules.js';
import { notifyStaff, notifyUser } from './notificationService.js';

const preparationNotFound = () =>
  createHttpError(404, 'This order has no pickup preparation yet', {
    code: 'PICKUP_PREPARATION_NOT_FOUND',
  });

const assertBeforePickup = (order) => {
  if (!BEFORE_PICKUP_DELIVERY_STATUSES.includes(order.delivery_status)) {
    throw conflict('ALREADY_PICKED_UP', 'This order has already been collected');
  }
};

// FR-27c, FR-27d.
export const savePickupPreparation = async (client, farmerId, orderId, preparation) => {
  const order = await lockFarmerOrder(client, farmerId, orderId);
  if (!order) {
    throw orderNotFound();
  }
  if (!PREPARABLE_ORDER_STATUSES.includes(order.order_status)) {
    throw conflict(
      'ORDER_NOT_PREPARABLE',
      'Only an agreed order that is still in progress takes a pickup preparation',
    );
  }
  assertBeforePickup(order);
  await upsertPickupPreparation(client, farmerId, order.id, preparation);
  return findFarmerPickupPreparation(client, farmerId, order.id);
};

// FR-27e: paid orders only.
export const markReadyForPickup = async (client, farmerId, orderId) => {
  const order = await lockFarmerOrder(client, farmerId, orderId);
  if (!order) {
    throw orderNotFound();
  }
  assertDeliverable(order);
  assertBeforePickup(order);
  if (order.delivery_status === 'ready_for_pickup') {
    throw conflict('ALREADY_READY', 'This order is already marked ready for pickup');
  }
  if (!(await findFarmerPickupPreparation(client, farmerId, order.id))) {
    throw conflict('PICKUP_PREPARATION_MISSING', 'Give the pickup details first');
  }

  await markPickupReady(client, farmerId, order.id);
  const change = { from: order.delivery_status, to: 'ready_for_pickup' };
  await setOrderDeliveryStatus(client, { partyId: farmerId }, order.id, change);
  await recordDeliveryStatus(client, order.id, { ...change, actorId: farmerId });

  const notice = {
    params: { order_id: order.id, order_number: order.order_number },
    entityType: 'order',
    entityId: order.id,
  };
  await notifyUser(client, {
    ...notice,
    userId: order.buyer_id,
    type: DELIVERY_NOTIFICATIONS.readyForPickup,
  });
  await notifyStaff(client, LOGISTICS_PERMISSION, {
    ...notice,
    type: DELIVERY_STAFF_NOTIFICATIONS.readyForPickup,
  });
  return findFarmerPickupPreparation(client, farmerId, order.id);
};

export const getFarmerPickupPreparation = async (client, farmerId, orderId) => {
  if (!(await findFarmerOrderRef(client, farmerId, orderId))) {
    throw orderNotFound();
  }
  const preparation = await findFarmerPickupPreparation(client, farmerId, orderId);
  if (!preparation) {
    throw preparationNotFound();
  }
  return preparation;
};

export const getPickupPreparationForStaff = async (client, orderId) => {
  if (!(await findOrderRef(client, orderId))) {
    throw orderNotFound();
  }
  const preparation = await findPickupPreparationForStaff(client, orderId);
  if (!preparation) {
    throw preparationNotFound();
  }
  return preparation;
};
