// FR-26c, FR-26d, FR-23a, FR-35d, decision 13: operations set each order's delivery charge and
// windows before payment. Every function runs inside the caller's transaction; the route requires
// `logistics`, so these act on any order.
import createHttpError from 'http-errors';
import { DELIVERY_PLAN_NOTIFICATIONS, PLANNABLE_STATUSES } from '../config/orders.js';
import { findDeliveryPlan, upsertDeliveryPlan } from '../models/deliveryPlanModel.js';
import { findLogisticsOrderById } from '../models/logisticsOrderModel.js';
import { STAFF_SCOPE, lockOrderForStaff, markDeliveryScheduled } from '../models/orderModel.js';
import {
  insertPlannedSnapshot,
  pointToSnapshot,
  retireCurrentSnapshot,
} from '../models/orderSnapshotModel.js';
import { insertStatusChange } from '../models/orderStatusHistoryModel.js';
import { auditChange } from './auditService.js';
import { notifyUser } from './notificationService.js';

const orderNotFound = () =>
  createHttpError(404, 'Order not found', { code: 'ORDER_NOT_FOUND' });

const conflict = (code, message) => createHttpError(409, message, { code });

export const presentLogisticsOrder = (row) => {
  const {
    has_delivery_plan: hasPlan,
    plan_delivery_charge,
    pickup_window_start,
    pickup_window_end,
    delivery_window_start,
    delivery_window_end,
    plan_set_by,
    plan_set_at,
    has_pickup_preparation: hasPreparation,
    pickup_location,
    ready_window_start,
    ready_window_end,
    package_count,
    ready_at,
    ...order
  } = row;
  return {
    ...order,
    delivery_plan: hasPlan
      ? {
          delivery_charge: plan_delivery_charge,
          pickup_window_start,
          pickup_window_end,
          delivery_window_start,
          delivery_window_end,
          set_by: plan_set_by,
          set_at: plan_set_at,
        }
      : null,
    pickup_preparation: hasPreparation
      ? {
          pickup_location,
          pickup_window_start: ready_window_start,
          pickup_window_end: ready_window_end,
          package_count,
          ready_at,
        }
      : null,
  };
};

// FR-23f, FR-24c: the amount is fixed once a payment starts, and a paid order keeps its terms.
const assertPlannable = (order) => {
  if (order.payment_status === 'pending' || order.has_open_payment) {
    throw conflict('PAYMENT_IN_PROGRESS', 'A payment for this order is in progress');
  }
  if (order.payment_status !== 'unpaid') {
    throw conflict('ORDER_ALREADY_PAID', 'This order is paid; its delivery plan can no longer change');
  }
  if (!PLANNABLE_STATUSES.includes(order.order_status)) {
    throw conflict(
      'ORDER_NOT_PLANNABLE',
      'Only an order both sides agreed to, and not yet paid, gets a delivery plan',
    );
  }
  // The expiry job may not have run yet.
  if (order.order_status === 'awaiting_payment' && order.payment_period_ended) {
    throw conflict('PAYMENT_PERIOD_ENDED', 'The payment period of this order has ended');
  }
};

const PLAN_FIELDS = [
  'delivery_charge',
  'pickup_window_start',
  'pickup_window_end',
  'delivery_window_start',
  'delivery_window_end',
];

const planValues = (row) => Object.fromEntries(PLAN_FIELDS.map((field) => [field, row[field]]));

const notifyParties = async (client, order, { created, plan, snapshot }) => {
  const type = created ? DELIVERY_PLAN_NOTIFICATIONS.set : DELIVERY_PLAN_NOTIFICATIONS.updated;
  const base = { order_id: order.id, order_number: order.order_number };
  const notice = (userId, params) =>
    notifyUser(client, {
      userId,
      type,
      params: { ...base, ...params },
      entityType: 'order',
      entityId: order.id,
    });
  // FR-26d, FR-1f: the buyer learns the charge and the delivery window, the farmer only when the
  // crop is collected. Neither learns what the other side was told.
  await notice(order.buyer_id, {
    snapshot_version: snapshot.version,
    delivery_charge: snapshot.delivery_charge,
    discount: snapshot.discount,
    total_payable: snapshot.total_payable,
    delivery_window_start: plan.delivery_window_start,
    delivery_window_end: plan.delivery_window_end,
  });
  await notice(order.farmer_id, {
    pickup_window_start: plan.pickup_window_start,
    pickup_window_end: plan.pickup_window_end,
  });
};

// FR-26c, FR-23a, decision 13. A second call replaces the plan, and each call writes a new
// snapshot version with the server-computed total, so the amount a buyer pays is always one
// recorded version.
//
// Only the order row is locked, not its aggregation pool: the plan changes neither the order's
// status nor its count, and a pool confirmation that waits for this lock takes no lock this
// transaction needs.
export const setDeliveryPlan = async (client, actor, orderId, plan) => {
  const order = await lockOrderForStaff(client, orderId);
  if (!order) {
    throw orderNotFound();
  }
  assertPlannable(order);

  const previous = await findDeliveryPlan(client, order.id);
  const saved = await upsertDeliveryPlan(client, order.id, plan, actor.actorId);
  await retireCurrentSnapshot(client, STAFF_SCOPE, order.id);
  const snapshot = await insertPlannedSnapshot(client, order.id, {
    deliveryCharge: plan.deliveryCharge,
    createdBy: actor.actorId,
  });
  if (!snapshot) {
    throw createHttpError(422, 'The order total would be too large', {
      code: 'ORDER_TOO_LARGE',
      errors: [{ field: 'delivery_charge', message: 'The order total would be too large' }],
    });
  }
  await pointToSnapshot(client, STAFF_SCOPE, order.id, snapshot.id);
  if (await markDeliveryScheduled(client, order.id)) {
    await insertStatusChange(client, {
      orderId: order.id,
      kind: 'delivery',
      from: order.delivery_status,
      to: 'scheduled',
      actorType: 'user',
      actorId: actor.actorId,
    });
  }
  // The plan row is overwritten on a change, so the audit entry keeps what it said before.
  await auditChange(client, actor, {
    action: previous ? 'order.delivery_plan_update' : 'order.delivery_plan_set',
    entityType: 'order',
    entityId: order.id,
    oldValues: previous ? planValues(previous) : null,
    newValues: {
      ...planValues(saved),
      snapshot_version: snapshot.version,
      promotion_id: snapshot.promotion_id,
      discount: snapshot.discount,
      total_payable: snapshot.total_payable,
    },
  });
  await notifyParties(client, order, { created: !previous, plan: saved, snapshot });

  return presentLogisticsOrder(await findLogisticsOrderById(client, order.id));
};
