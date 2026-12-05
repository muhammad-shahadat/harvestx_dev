// FR-16 to FR-18, FR-20e, FR-20g. District totals and automatic confirmation. Every function runs
// inside the caller's transaction. Lock order (see aggregationPoolModel.js): an unpooled order,
// then the pool, then the pool's orders, then listings. A threshold change takes the district and
// crop lock exclusively before any of these.
import createHttpError from 'http-errors';
import {
  AGGREGATION_ORDER_NOTIFICATIONS,
  AGGREGATION_STAFF_NOTIFICATIONS,
  AGGREGATION_STAFF_PERMISSION,
  SHORTFALL_RELEASE_REASONS,
} from '../config/aggregation.js';
import { ORDER_NOTIFICATIONS } from '../config/orders.js';
import {
  addOrderToPool,
  closePool,
  ensureOpenPool,
  expireShortfallOrders,
  findPoolById,
  findProgress,
  lockOpenPool,
  lockPoolById,
  lockUnpromptedShortfallOrders,
  reachPoolIfMet,
  removeOrderFromPool,
} from '../models/aggregationPoolModel.js';
import {
  deactivateThreshold,
  findActiveThreshold,
  findThresholdById,
  insertThreshold,
  lockActiveThreshold,
  lockAggregationKey,
} from '../models/aggregationThresholdModel.js';
import { findLiveListingForOrder } from '../models/listingBrowseModel.js';
import { districtExists, isActiveCrop } from '../models/masterDataModel.js';
import {
  STAFF_SCOPE,
  confirmWaitingPoolOrders,
  findBuyerOrderAggregation,
  findOrderPoolId,
  findOrderPoolKey,
  lockBuyerOrder,
  markOrderCounted,
  moveToAwaitingAggregation,
  moveToAwaitingPayment,
  setShortfallChoice,
} from '../models/orderModel.js';
import { insertStatusChange } from '../models/orderStatusHistoryModel.js';
import {
  releaseOrderReservation,
  syncReservationExpiry,
} from '../models/stockReservationModel.js';
import { auditChange } from './auditService.js';
import { notifyStaff, notifyUser } from './notificationService.js';
import { getOrder } from './orderService.js';

const conflict = (code, message) => createHttpError(409, message, { code });

const refuse = (code, message, field) =>
  createHttpError(422, message, { code, errors: [{ field, message }] });

const orderNotFound = () =>
  createHttpError(404, 'Order not found', { code: 'ORDER_NOT_FOUND' });

const party = (userId) => ({ partyId: userId });

const recordStatus = (client, orderId, { from, to, actorId = null, reason = null }) =>
  insertStatusChange(client, {
    orderId,
    kind: 'order',
    from,
    to,
    actorType: actorId ? 'user' : 'system',
    actorId,
    reason,
  });

const notifyAboutOrder = (client, userId, type, order, params = {}) =>
  notifyUser(client, {
    userId,
    type,
    params: { order_id: order.id, order_number: order.order_number, ...params },
    entityType: 'order',
    entityId: order.id,
  });

const notifyOperations = (client, type, pool, params = {}) =>
  notifyStaff(client, AGGREGATION_STAFF_PERMISSION, {
    type,
    params: {
      pool_id: pool.id,
      district_id: pool.district_id,
      crop_id: pool.crop_id,
      total_kg: pool.total_kg,
      ...params,
    },
    entityType: 'aggregation_pool',
    entityId: pool.id,
  });

// An order that may be pooled is locked after its pool. The pool id is read first without a lock;
// it is set once and never changes, so the only surprise is an order that joined a pool in the
// meantime, whose pool is then locked too.
export const lockOrderWithPool = async (client, scope, orderId, lockOrder) => {
  const poolId = await findOrderPoolId(client, scope, orderId);
  if (poolId) {
    await lockPoolById(client, poolId);
  }
  const order = await lockOrder();
  if (order?.aggregation_pool_id && order.aggregation_pool_id !== poolId) {
    await lockPoolById(client, order.aggregation_pool_id);
  }
  return order;
};

// The open pool of a district and crop, locked; opened when there is none. A pool may be closed
// between the two statements, so this tries again a few times.
const lockPoolForOrder = async (client, key, orderId) => {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await ensureOpenPool(client, {
      districtId: key.district_id,
      cropId: key.crop_id,
      orderId,
    });
    const pool = await lockOpenPool(client, key.district_id, key.crop_id);
    if (pool) {
      return pool;
    }
  }
  throw conflict('AGGREGATION_BUSY', 'The district total is changing; try again');
};

// FR-17b, FR-17c, FR-16d. Call with the pool locked. Each confirmed order gets its own history
// row and notices; `skipOrderId` is the order whose own answer already told both parties.
const confirmPool = async (client, pool, { cause, thresholdKg = null, skipOrderId = null }) => {
  const confirmed = await confirmWaitingPoolOrders(client, pool.id);
  for (const order of confirmed) {
    await recordStatus(client, order.id, { from: 'awaiting_aggregation', to: 'awaiting_payment' });
    if (order.id === skipOrderId) {
      continue;
    }
    for (const userId of [order.buyer_id, order.farmer_id]) {
      await notifyAboutOrder(client, userId, AGGREGATION_ORDER_NOTIFICATIONS.confirmed, order, {
        cause,
        payment_deadline_at: order.payment_deadline_at,
      });
    }
  }
  if (cause === 'threshold_reached') {
    await notifyOperations(client, AGGREGATION_STAFF_NOTIFICATIONS.reached, pool, {
      threshold_kg: thresholdKg,
      confirmed_order_count: confirmed.length,
    });
  }
  return confirmed;
};

// FR-17e, FR-16d: the order goes straight to payment, counted in `poolId` if it has one.
const payNow = async (client, scope, order, { from, actorId, acceptedAt, reserve, poolId }) => {
  const paymentDeadline = await moveToAwaitingPayment(client, scope, order.id, {
    from,
    acceptedAt,
  });
  await reserve();
  if (poolId) {
    await markOrderCounted(client, scope, order.id, poolId);
    await addOrderToPool(client, scope, poolId, order.id);
  }
  await recordStatus(client, order.id, { from, to: 'awaiting_payment', actorId });
  return { orderStatus: 'awaiting_payment', paymentDeadline };
};

// FR-17a, FR-17b, FR-17d, FR-17e, FR-16d, FR-20e. The order was just agreed (accepted, or its
// changes confirmed). It waits for its district total, or goes to payment when no threshold
// applies or the total was already reached. `reserve` holds its stock and throws when there is too
// little, which rolls the whole change back.
export const settleAgreedOrder = async (
  client,
  scope,
  order,
  { from, actorId, acceptedAt = null, reserve },
) => {
  const key = await findOrderPoolKey(client, scope, order.id);
  await lockAggregationKey(client, key.district_id, key.crop_id, { shared: true });
  const threshold = await findActiveThreshold(client, key.district_id, key.crop_id);
  if (!threshold) {
    return payNow(client, scope, order, { from, actorId, acceptedAt, reserve, poolId: null });
  }
  const pool = await lockPoolForOrder(client, key, order.id);
  if (pool.status === 'reached') {
    return payNow(client, scope, order, { from, actorId, acceptedAt, reserve, poolId: pool.id });
  }

  await moveToAwaitingAggregation(client, scope, order.id, { from, poolId: pool.id, acceptedAt });
  await reserve();
  await addOrderToPool(client, scope, pool.id, order.id);
  await recordStatus(client, order.id, { from, to: 'awaiting_aggregation', actorId });

  const reached = await reachPoolIfMet(client, pool.id, threshold.min_kg);
  if (!reached) {
    return { orderStatus: 'awaiting_aggregation', paymentDeadline: null };
  }
  const confirmed = await confirmPool(client, reached, {
    cause: 'threshold_reached',
    thresholdKg: threshold.min_kg,
    skipOrderId: order.id,
  });
  const own = confirmed.find((row) => row.id === order.id);
  return { orderStatus: 'awaiting_payment', paymentDeadline: own.payment_deadline_at };
};

// FR-17f, FR-18c, FR-20g: call after a pooled order ended (cancelled or expired). Its kg leave the
// total; when the pool had already reached the threshold, operations decide whether to proceed.
export const leavePool = async (client, scope, order) => {
  if (!order.aggregation_pool_id) {
    return;
  }
  const pool = await removeOrderFromPool(client, scope, order.id);
  if (pool?.reached_at) {
    await notifyOperations(client, AGGREGATION_STAFF_NOTIFICATIONS.reduced, pool, {
      order_id: order.id,
      order_number: order.order_number,
    });
  }
};

// --- Thresholds (FR-16) ---------------------------------------------------------------------------

const thresholdValues = (row) => row && { id: row.id, min_kg: row.min_kg };

// FR-16a, FR-16c, FR-36h: a new value replaces the active one, which is kept as history. Orders not
// yet confirmed follow the new value at once: a lower one may confirm the waiting orders.
export const setThreshold = async (client, actor, { districtId, cropId, minKg, reason }) => {
  if (!(await districtExists(client, districtId))) {
    throw refuse('DISTRICT_NOT_FOUND', 'No such district', 'district_id');
  }
  if (!(await isActiveCrop(client, cropId))) {
    throw refuse('CROP_NOT_FOUND', 'No such active crop', 'crop_id');
  }
  await lockAggregationKey(client, districtId, cropId, { shared: false });
  const previous = await lockActiveThreshold(client, districtId, cropId);
  if (previous) {
    await deactivateThreshold(client, previous.id);
  }
  const created = await insertThreshold(client, {
    districtId,
    cropId,
    minKg,
    setBy: actor.actorId,
  });

  let confirmed = [];
  const pool = await lockOpenPool(client, districtId, cropId);
  if (pool?.status === 'collecting') {
    const reached = await reachPoolIfMet(client, pool.id, minKg);
    if (reached) {
      confirmed = await confirmPool(client, reached, {
        cause: 'threshold_reached',
        thresholdKg: minKg,
      });
    }
  }
  await auditChange(client, actor, {
    action: previous ? 'aggregation_threshold.replace' : 'aggregation_threshold.create',
    entityType: 'aggregation_threshold',
    entityId: created.id,
    reason,
    oldValues: thresholdValues(previous),
    newValues: {
      id: created.id,
      district_id: districtId,
      crop_id: cropId,
      min_kg: minKg,
      confirmed_order_count: confirmed.length,
    },
  });
  return {
    threshold: await findThresholdById(client, created.id),
    replaced_threshold_id: previous?.id ?? null,
    confirmed_order_count: confirmed.length,
  };
};

// FR-16c, FR-16d: with no threshold, orders no longer wait. The waiting ones move to Awaiting
// Payment and their pool closes; a pool that already reached its total stays for operations.
export const removeThreshold = async (client, actor, thresholdId, { reason }) => {
  const found = await findThresholdById(client, thresholdId);
  if (!found) {
    throw createHttpError(404, 'Threshold not found', { code: 'THRESHOLD_NOT_FOUND' });
  }
  await lockAggregationKey(client, found.district_id, found.crop_id, { shared: false });
  const removed = await deactivateThreshold(client, thresholdId);
  if (!removed) {
    throw conflict('THRESHOLD_NOT_ACTIVE', 'This threshold is no longer active');
  }

  let confirmed = [];
  let closedPoolId = null;
  const pool = await lockOpenPool(client, found.district_id, found.crop_id);
  if (pool?.status === 'collecting') {
    confirmed = await confirmPool(client, pool, { cause: 'threshold_removed' });
    await closePool(client, pool.id, actor.actorId);
    closedPoolId = pool.id;
  }
  await auditChange(client, actor, {
    action: 'aggregation_threshold.deactivate',
    entityType: 'aggregation_threshold',
    entityId: thresholdId,
    reason,
    oldValues: { is_active: true, min_kg: removed.min_kg },
    newValues: {
      is_active: false,
      closed_pool_id: closedPoolId,
      confirmed_order_count: confirmed.length,
    },
  });
  return {
    threshold: await findThresholdById(client, thresholdId),
    closed_pool_id: closedPoolId,
    confirmed_order_count: confirmed.length,
  };
};

// --- Progress (FR-18a) ----------------------------------------------------------------------------

// Totals only. With no active threshold the district and crop do not pool (FR-16d).
const presentProgress = (row) => {
  if (row.threshold_kg === null) {
    return {
      applies: false,
      threshold_kg: null,
      total_kg: null,
      remaining_kg: null,
      status: null,
      deadline_at: null,
      reached_at: null,
    };
  }
  return {
    applies: true,
    threshold_kg: row.threshold_kg,
    total_kg: row.total_kg,
    remaining_kg: row.remaining_kg,
    status: row.pool_status ?? 'collecting',
    deadline_at: row.pool_status === 'collecting' ? row.deadline_at : null,
    reached_at: row.reached_at,
  };
};

export const getListingProgress = async (client, listingId) => {
  const listing = await findLiveListingForOrder(client, listingId);
  if (!listing) {
    throw createHttpError(404, 'Listing not found', { code: 'LISTING_NOT_FOUND' });
  }
  const progress = await findProgress(client, listing.district_id, listing.crop_id);
  return {
    listing_id: listing.id,
    district_id: listing.district_id,
    crop_id: listing.crop_id,
    unit: 'kg',
    ...presentProgress(progress),
  };
};

// The buyer's own order: its pool's totals, its own counted kg, deadline and choice.
export const getOrderProgress = async (client, buyerId, orderId) => {
  const row = await findBuyerOrderAggregation(client, buyerId, orderId);
  if (!row) {
    throw orderNotFound();
  }
  const applies = row.is_counted || row.threshold_kg !== null;
  return {
    order_id: row.order_id,
    order_status: row.order_status,
    district_id: row.district_id,
    crop_id: row.crop_id,
    unit: 'kg',
    applies,
    threshold_kg: row.threshold_kg,
    total_kg: row.pool_id ? row.total_kg : applies ? '0.000' : null,
    pool_status: row.pool_id ? row.pool_status : applies ? 'collecting' : null,
    reached_at: row.reached_at,
    is_counted: row.is_counted,
    counted_kg: row.counted_kg,
    counted_at: row.counted_at,
    aggregation_deadline_at: row.aggregation_deadline_at,
    shortfall: {
      deadline_passed: row.deadline_passed === true,
      can_choose: row.can_choose_shortfall === true,
      answer_by: row.is_counted && row.shortfall_choice === null ? row.shortfall_answer_by : null,
      choice: row.shortfall_choice,
      wait_until: row.wait_until,
    },
  };
};

// --- Shortfall (FR-18b, FR-18c) -------------------------------------------------------------------

// Only after the deadline, once, and within the answer period.
const assertShortfallOpen = (order) => {
  if (order.order_status !== 'awaiting_aggregation') {
    throw conflict('ORDER_NOT_AWAITING_AGGREGATION', 'This order is not waiting for its district total');
  }
  if (!order.aggregation_deadline_passed) {
    throw conflict('AGGREGATION_DEADLINE_NOT_PASSED', 'The aggregation deadline has not passed yet');
  }
  if (order.shortfall_choice) {
    throw conflict('SHORTFALL_ALREADY_CHOSEN', 'You already chose for this order');
  }
  if (!order.within_shortfall_answer_period) {
    throw conflict('SHORTFALL_PERIOD_ENDED', 'The time to choose has ended');
  }
};

// FR-18c: wait for a further period, or cancel with no charge (nothing was paid) and release the
// stock (FR-20g).
export const chooseShortfall = async (client, buyerId, orderId, { choice }) => {
  const scope = party(buyerId);
  const order = await lockOrderWithPool(client, scope, orderId, () =>
    lockBuyerOrder(client, buyerId, orderId),
  );
  if (!order) {
    throw orderNotFound();
  }
  assertShortfallOpen(order);

  const chosen = await setShortfallChoice(client, buyerId, order.id, choice);
  if (choice === 'wait') {
    await syncReservationExpiry(client, scope, order.id);
    await notifyAboutOrder(client, order.farmer_id, AGGREGATION_ORDER_NOTIFICATIONS.waiting, order, {
      wait_until: chosen.wait_until,
    });
  } else {
    await releaseOrderReservation(client, scope, order.id, {
      reason: SHORTFALL_RELEASE_REASONS.cancel,
      actorId: buyerId,
    });
    await leavePool(client, scope, order);
    await recordStatus(client, order.id, {
      from: 'awaiting_aggregation',
      to: 'cancelled',
      actorId: buyerId,
    });
    await notifyAboutOrder(client, order.farmer_id, ORDER_NOTIFICATIONS.cancelled, order, {
      cancelled_by: 'buyer',
      cause: 'aggregation_shortfall',
    });
  }
  return getOrder(client, buyerId, order.id);
};

// Job, for one pool it has locked: end the orders whose wait or answer period is over, then prompt
// the buyers not asked yet. Both are conditional, so a second run changes nothing.
export const processShortfallPool = async (client, poolId) => {
  const expired = await expireShortfallOrders(client, poolId);
  for (const order of expired) {
    await releaseOrderReservation(client, STAFF_SCOPE, order.id, {
      reason: SHORTFALL_RELEASE_REASONS.expired,
      actorId: null,
    });
    await leavePool(client, STAFF_SCOPE, { ...order, aggregation_pool_id: poolId });
    await recordStatus(client, order.id, { from: 'awaiting_aggregation', to: 'expired' });
    for (const userId of [order.buyer_id, order.farmer_id]) {
      await notifyAboutOrder(client, userId, AGGREGATION_ORDER_NOTIFICATIONS.expired, order, {
        shortfall_choice: order.shortfall_choice,
      });
    }
  }

  const toPrompt = await lockUnpromptedShortfallOrders(client, poolId);
  if (toPrompt.length > 0) {
    const pool = await lockPoolById(client, poolId);
    const threshold = await findActiveThreshold(client, pool.district_id, pool.crop_id);
    for (const order of toPrompt) {
      await syncReservationExpiry(client, STAFF_SCOPE, order.id);
      await notifyAboutOrder(client, order.buyer_id, AGGREGATION_ORDER_NOTIFICATIONS.shortfall, order, {
        total_kg: pool.total_kg,
        threshold_kg: threshold?.min_kg ?? null,
        answer_by: order.answer_by,
      });
    }
  }
  return { expired: expired.length, prompted: toPrompt.length };
};

// --- Operations (FR-17f) --------------------------------------------------------------------------

// The run for a reached pool is dispatched. A pool still collecting has buyers waiting on it, so
// it cannot be closed; it ends through its threshold or the shortfall job.
export const closePoolAsStaff = async (client, actor, poolId, { reason }) => {
  const pool = await lockPoolById(client, poolId);
  if (!pool) {
    throw createHttpError(404, 'Pool not found', { code: 'POOL_NOT_FOUND' });
  }
  if (pool.status === 'closed') {
    throw conflict('POOL_ALREADY_CLOSED', 'This pool is already closed');
  }
  if (pool.status !== 'reached') {
    throw conflict('POOL_NOT_REACHED', 'Only a pool that reached its threshold can be closed');
  }
  await closePool(client, pool.id, actor.actorId);
  await auditChange(client, actor, {
    action: 'aggregation_pool.close',
    entityType: 'aggregation_pool',
    entityId: pool.id,
    reason,
    oldValues: { status: pool.status, total_kg: pool.total_kg },
    newValues: { status: 'closed' },
  });
  return findPoolById(client, pool.id);
};
