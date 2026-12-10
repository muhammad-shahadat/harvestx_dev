// FR-22f, FR-23f, FR-27a, FR-27f: delivery runs. Every function runs inside the caller's
// transaction; the route requires `logistics`.
//
// Lock order (deliveryRunModel.js): the run, then its orders in id order. The order lock is what
// keeps two runs from taking one order: the second waits, then finds the first one's shipment.
import createHttpError from 'http-errors';
import { DELIVERY_NOTIFICATIONS, SETTLED_SHIPMENT_STATUSES } from '../config/delivery.js';
import { lockDeliveryPartnerForUse } from '../models/deliveryPartnerModel.js';
import {
  findDeliveryRunById,
  findRunShipments,
  insertDeliveryRun,
  isRunDateAllowed,
  lockDeliveryRun,
  setDeliveryRunStatus,
} from '../models/deliveryRunModel.js';
import { districtExists } from '../models/masterDataModel.js';
import { STAFF_SCOPE, lockOrderInScope, markDeliveryScheduled } from '../models/orderModel.js';
import {
  insertShipment,
  insertShipmentEvent,
  lockOrderShipment,
  reassignShipment,
  releaseShipment,
} from '../models/shipmentModel.js';
import {
  assertDeliverable,
  conflict,
  notifyOrderParties,
  recordDeliveryStatus,
  refuse,
} from './deliveryRules.js';

const runNotFound = () =>
  createHttpError(404, 'Delivery run not found', { code: 'DELIVERY_RUN_NOT_FOUND' });

export const getDeliveryRun = async (client, runId) => {
  const run = await findDeliveryRunById(client, runId);
  if (!run) {
    throw runNotFound();
  }
  return { ...run, shipments: await findRunShipments(client, runId) };
};

const requireActivePartner = async (client, partnerId) => {
  const partner = await lockDeliveryPartnerForUse(client, partnerId);
  if (!partner) {
    throw refuse('DELIVERY_PARTNER_NOT_FOUND', 'No such delivery partner', 'partner_id');
  }
  if (!partner.is_active) {
    throw conflict('DELIVERY_PARTNER_INACTIVE', 'This delivery partner is switched off');
  }
  return partner;
};

// FR-23f, FR-27a, FR-27f: one paid order onto a planned run, with the run locked.
const assignOrder = async (client, actor, run, orderId, field) => {
  const order = await lockOrderInScope(client, STAFF_SCOPE, orderId);
  if (!order) {
    throw refuse('ORDER_NOT_FOUND', 'No such order', field);
  }
  assertDeliverable(order, field);

  const existing = await lockOrderShipment(client, STAFF_SCOPE, order.id);
  const target = { runId: run.id, partnerId: run.partner_id };
  let shipmentId = existing?.id;
  if (!existing) {
    shipmentId = await insertShipment(client, { orderId: order.id, ...target });
  } else if (!(await reassignShipment(client, existing.id, target))) {
    const message = `Order ${order.order_number} is already on a run`;
    throw conflict('ORDER_ALREADY_ASSIGNED', message, [{ field, message }]);
  }
  await insertShipmentEvent(client, {
    shipmentId,
    status: 'scheduled',
    recordedBy: actor.actorId,
  });
  if (await markDeliveryScheduled(client, order.id)) {
    await recordDeliveryStatus(client, order.id, {
      from: order.delivery_status,
      to: 'scheduled',
      actorId: actor.actorId,
    });
  }
  await notifyOrderParties(client, order, DELIVERY_NOTIFICATIONS.assigned, {
    run_date: run.run_date,
  });
};

// FR-27a: one or more paid orders per run. All of them are assigned or none is.
export const createDeliveryRun = async (client, actor, data) => {
  const partner = await requireActivePartner(client, data.partnerId);
  if (!(await districtExists(client, data.districtId))) {
    throw refuse('DISTRICT_NOT_FOUND', 'No such district', 'district_id');
  }
  if (!(await isRunDateAllowed(client, data.runDate))) {
    throw refuse('RUN_DATE_PASSED', 'The run date is already past', 'run_date');
  }
  const run = await insertDeliveryRun(
    client,
    { ...data, vehicleReg: data.vehicleReg ?? partner.vehicle_reg },
    actor.actorId,
  );
  // Locked in id order, so two runs that share orders cannot wait on each other in a circle.
  const requested = data.orderIds.map((id, index) => ({ id, field: `order_ids.${index}` }));
  for (const { id, field } of requested.toSorted((a, b) => a.id.localeCompare(b.id))) {
    await assignOrder(client, actor, run, id, field);
  }
  return getDeliveryRun(client, run.id);
};

const lockRunIn = async (client, runId, statuses) => {
  const run = await lockDeliveryRun(client, runId);
  if (!run) {
    throw runNotFound();
  }
  if (!statuses.includes(run.status)) {
    throw conflict('DELIVERY_RUN_WRONG_STATUS', `This run is ${run.status}`);
  }
  return run;
};

export const addOrderToRun = async (client, actor, runId, orderId) => {
  const run = await lockRunIn(client, runId, ['planned']);
  await requireActivePartner(client, run.partner_id);
  await assignOrder(client, actor, run, orderId, 'order_id');
  return getDeliveryRun(client, run.id);
};

// The run's orders, locked, each with its shipment as it is once the lock is held.
const lockRunContents = async (client, runId) => {
  const listed = await findRunShipments(client, runId);
  const contents = [];
  for (const orderId of listed.map((row) => row.order_id).toSorted()) {
    const order = await lockOrderInScope(client, STAFF_SCOPE, orderId);
    const shipment = await lockOrderShipment(client, STAFF_SCOPE, orderId);
    contents.push({ order, shipment });
  }
  return contents;
};

const isCancelled = ({ order }) => order.order_status === 'cancelled';

// FR-27a, FR-22c. A cancelled order is never dispatched: it is left out, its row untouched, and
// named in the answer so it is not loaded. An undecided cancellation holds the whole run back,
// because the order may or may not travel.
export const dispatchDeliveryRun = async (client, runId) => {
  const run = await lockRunIn(client, runId, ['planned']);
  await requireActivePartner(client, run.partner_id);
  const contents = await lockRunContents(client, run.id);
  const live = contents.filter((entry) => !isCancelled(entry));
  for (const { order } of live) {
    assertDeliverable(order);
  }
  if (live.length === 0) {
    throw conflict('DELIVERY_RUN_EMPTY', 'This run has no order left to deliver');
  }
  await setDeliveryRunStatus(client, run.id, { from: 'planned', to: 'dispatched' });
  return {
    ...(await getDeliveryRun(client, run.id)),
    excluded_order_ids: contents.filter(isCancelled).map(({ order }) => order.id),
  };
};

export const completeDeliveryRun = async (client, runId) => {
  const run = await lockRunIn(client, runId, ['dispatched']);
  const contents = await lockRunContents(client, run.id);
  const open = contents.filter(
    (entry) => !isCancelled(entry) && !SETTLED_SHIPMENT_STATUSES.includes(entry.shipment.status),
  );
  if (open.length > 0) {
    throw conflict(
      'DELIVERY_RUN_HAS_OPEN_SHIPMENTS',
      'Every shipment must be delivered or in delivery exception first',
      open.map(({ order, shipment }) => ({
        field: 'shipments',
        message: `Order ${order.order_number} is ${shipment.status}`,
      })),
    );
  }
  await setDeliveryRunStatus(client, run.id, { from: 'dispatched', to: 'completed' });
  return getDeliveryRun(client, run.id);
};

// FR-22f, FR-27a: only before pickup. The orders wait for another run; a cancelled order's
// shipment stays as it was.
export const cancelDeliveryRun = async (client, runId) => {
  const run = await lockRunIn(client, runId, ['planned', 'dispatched']);
  const contents = await lockRunContents(client, run.id);
  if (contents.some(({ shipment }) => shipment.status !== 'scheduled')) {
    throw conflict('DELIVERY_RUN_PICKED_UP', 'This run can no longer be cancelled: pickup began');
  }
  for (const entry of contents.filter((item) => !isCancelled(item))) {
    await releaseShipment(client, entry.shipment.id, run.id);
    await notifyOrderParties(client, entry.order, DELIVERY_NOTIFICATIONS.runCancelled, {
      run_date: run.run_date,
    });
  }
  await setDeliveryRunStatus(client, run.id, { from: run.status, to: 'cancelled' });
  return getDeliveryRun(client, run.id);
};
