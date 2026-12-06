// FR-31b, FR-31d, FR-31g, FR-32a to FR-32f, FR-36h. A payout is a record of a transfer staff make
// outside the system: nothing here moves money or calls anyone. Every function runs inside the
// caller's transaction.
//
// Lock order: the order, the settlement, the payout method, the payout. Refunds, complaints and
// acceptance take the order lock too, so the statement cannot change while a payout is judged.
import createHttpError from 'http-errors';
import { PAYOUT_NOTIFICATIONS, PAYOUT_PERMISSION } from '../config/payouts.js';
import { REFUND_STAFF_NOTIFICATIONS } from '../config/refunds.js';
import { STAFF_SCOPE, lockOrderInScope, setOrderPayoutState } from '../models/orderModel.js';
import { insertStatusChange } from '../models/orderStatusHistoryModel.js';
import {
  isPayoutMethodStillVerified,
  lockVerifiedPayoutMethod,
} from '../models/payoutMethodModel.js';
import {
  findOpenPayoutId,
  findOrderPayout,
  findPayoutForStaff,
  findPayoutOrderId,
  findPayoutRoom,
  findUnretriedPayoutIds,
  insertPayout,
  isPastOrToday,
  lockPayout,
  setPayoutStatus,
} from '../models/payoutModel.js';
import {
  findSettlementOrderId,
  lockCurrentSettlement,
  syncSettlementHold,
} from '../models/settlementModel.js';
import { auditChange } from './auditService.js';
import { notifyStaff, notifyUser } from './notificationService.js';

const payoutNotFound = () =>
  createHttpError(404, 'Payout not found', { code: 'PAYOUT_NOT_FOUND' });

const settlementNotFound = () =>
  createHttpError(404, 'Settlement not found', { code: 'SETTLEMENT_NOT_FOUND' });

const conflict = (code, message) => createHttpError(409, message, { code });

const refuse = (code, message, field) =>
  createHttpError(422, message, { code, errors: [{ field, message }] });

// FR-30h, FR-31g, FR-25e: asked again from the complaints and refunds themselves, so a payout
// never rests on a flag that something forgot to update.
const lockSettledStatement = async (client, orderId) => {
  await syncSettlementHold(client, orderId);
  return lockCurrentSettlement(client, orderId);
};

const assertEligible = (settlement) => {
  if (settlement.eligibility !== 'eligible') {
    throw conflict('SETTLEMENT_HELD', `The settlement is held: ${settlement.hold_reason}`);
  }
};

const methodNotVerified = () =>
  conflict('PAYOUT_METHOD_NOT_VERIFIED', 'The farmer has no verified payout method for this');

// FR-32b, FR-32f, FR-36h: what every change of status writes besides the payout itself. The
// farmer reads the history, so it carries no staff text.
const recordChange = async (client, actor, order, payout, { action, from, to, reason, values }) => {
  await setOrderPayoutState(client, order.id, to);
  await insertStatusChange(client, {
    orderId: order.id,
    kind: 'payout',
    from,
    to,
    actorType: 'user',
    actorId: actor.actorId,
  });
  await auditChange(client, actor, {
    action,
    entityType: 'payout',
    entityId: payout.id,
    reason,
    oldValues: from ? { status: from } : null,
    newValues: { status: to, ...values },
  });
  await notifyUser(client, {
    userId: order.farmer_id,
    type: PAYOUT_NOTIFICATIONS[to],
    params: {
      payout_id: payout.id,
      order_id: order.id,
      order_number: order.order_number,
      amount: payout.amount,
    },
    entityType: 'payout',
    entityId: payout.id,
  });
};

// FR-32c: a failed or reversed payout is re-initiated by naming it. Returns the attempt it
// follows, or null for a first one.
const checkRetry = async (client, orderId, retryOfId) => {
  if (!retryOfId) {
    if ((await findUnretriedPayoutIds(client, orderId)).length > 0) {
      throw conflict(
        'PAYOUT_RETRY_REQUIRED',
        'An earlier payout of this order failed or was reversed; send retry_of_id and a reason',
      );
    }
    return null;
  }
  const earlier = await findOrderPayout(client, orderId, retryOfId);
  if (!earlier) {
    throw refuse('PAYOUT_RETRY_UNKNOWN', 'No such payout on this order', 'retry_of_id');
  }
  if (!['failed', 'reversed'].includes(earlier.status)) {
    throw conflict('PAYOUT_NOT_RETRYABLE', 'Only a failed or reversed payout can be retried');
  }
  if (earlier.already_retried) {
    throw conflict('PAYOUT_ALREADY_RETRIED', 'This payout was already retried');
  }
  return earlier;
};

// FR-31b, FR-31g, FR-32a, FR-32c, FR-32d. One payout of an order is under way at a time, so two
// staff paying the same statement make one record.
export const createPayout = async (client, actor, { settlementId, amount, retryOfId, reason }) => {
  const orderId = await findSettlementOrderId(client, settlementId);
  if (!orderId) {
    throw settlementNotFound();
  }
  const order = await lockOrderInScope(client, STAFF_SCOPE, orderId);
  const settlement = await lockSettledStatement(client, order.id);
  if (settlement.id !== settlementId) {
    throw conflict('SETTLEMENT_NOT_CURRENT', 'A newer version of this settlement exists');
  }
  assertEligible(settlement);
  if (await findOpenPayoutId(client, order.id)) {
    throw conflict('PAYOUT_ALREADY_OPEN', 'A payout of this order is already under way');
  }
  const earlier = await checkRetry(client, order.id, retryOfId);
  const method = await lockVerifiedPayoutMethod(client, order.farmer_id);
  if (!method) {
    throw methodNotVerified();
  }
  const room = await findPayoutRoom(client, order.id, amount);
  if (!room.fits) {
    throw refuse(
      'PAYOUT_ABOVE_NET_PAYABLE',
      `At most ${room.available} can still be paid out for this order`,
      'amount',
    );
  }
  const id = await insertPayout(client, {
    settlementId: settlement.id,
    orderId: order.id,
    farmerId: order.farmer_id,
    payoutMethodId: method.id,
    amount,
    channel: method.kind,
    attemptNo: earlier ? earlier.attempt_no + 1 : 1,
    retryOfId,
    reason,
    recordedBy: actor.actorId,
  });
  const payout = await findPayoutForStaff(client, id);
  await recordChange(client, actor, order, payout, {
    action: 'payout.create',
    from: null,
    to: 'pending',
    reason,
    values: {
      order_id: order.id,
      settlement_id: settlement.id,
      payout_method_id: method.id,
      amount: payout.amount,
      retry_of_id: retryOfId,
    },
  });
  return payout;
};

const lockStaffPayout = async (client, payoutId) => {
  const orderId = await findPayoutOrderId(client, payoutId);
  if (!orderId) {
    throw payoutNotFound();
  }
  const order = await lockOrderInScope(client, STAFF_SCOPE, orderId);
  const settlement = await lockSettledStatement(client, order.id);
  const payout = await lockPayout(client, order.id, payoutId);
  if (!payout) {
    throw payoutNotFound();
  }
  return { order, settlement, payout };
};

const changeStatus = async (client, actor, { order, payout }, change) => {
  await setPayoutStatus(client, payout.id, {
    from: payout.status,
    to: change.to,
    reference: change.reference,
    paidOn: change.paidOn,
    reason: change.reason,
    recordedBy: actor.actorId,
  });
  await recordChange(client, actor, order, payout, { ...change, from: payout.status });
  return findPayoutForStaff(client, payout.id);
};

const assertStatus = (payout, allowed, code) => {
  if (!allowed.includes(payout.status)) {
    throw conflict(
      code,
      `This payout is ${payout.status}; only a ${allowed.join(' or ')} payout allows this`,
    );
  }
};

// FR-31b, FR-31g, FR-32b, FR-32d: the last check before money is sent. The payout may be old: a
// refund may have held the statement or lowered it, or the farmer may have changed accounts. A
// held payout stays pending.
export const startPayout = async (client, actor, payoutId) => {
  const locked = await lockStaffPayout(client, payoutId);
  const { order, settlement, payout } = locked;
  assertStatus(payout, ['pending'], 'PAYOUT_NOT_PENDING');
  assertEligible(settlement);
  if (!(await isPayoutMethodStillVerified(client, payout.payout_method_id))) {
    throw methodNotVerified();
  }
  if ((await findPayoutRoom(client, order.id)).exceeded) {
    throw conflict(
      'PAYOUT_ABOVE_NET_PAYABLE',
      'The payout no longer fits the net payable; mark it failed and record a new one',
    );
  }
  return changeStatus(client, actor, locked, {
    action: 'payout.start_processing',
    to: 'processing',
  });
};

// FR-32a, FR-32b, decision 14. This records a transfer that was started through startPayout and
// has now been made, so it is written down even if a refund lowered the net payable meanwhile;
// payout staff are then told to recover the difference.
export const markPayoutPaid = async (client, actor, payoutId, { reference, paidOn }) => {
  const locked = await lockStaffPayout(client, payoutId);
  const { order, payout } = locked;
  assertStatus(payout, ['processing'], 'PAYOUT_NOT_PROCESSING');
  if (!(await isPastOrToday(client, paidOn))) {
    throw refuse('PAID_ON_IN_FUTURE', 'The payment date cannot be after today', 'paid_on');
  }
  const paid = await changeStatus(client, actor, locked, {
    action: 'payout.mark_paid',
    to: 'paid',
    reference,
    paidOn,
    values: { reference, paid_on: paidOn },
  });
  const room = await findPayoutRoom(client, order.id);
  if (room.overpaid) {
    await notifyStaff(client, PAYOUT_PERMISSION, {
      type: REFUND_STAFF_NOTIFICATIONS.recoveryNeeded,
      params: {
        order_id: order.id,
        order_number: order.order_number,
        settlement_id: room.settlement_id,
        net_payable: room.net_payable,
        paid_out: room.paid_out,
        payout_id: payout.id,
      },
      entityType: 'settlement',
      entityId: room.settlement_id,
    });
  }
  return paid;
};

// FR-32b, FR-32c.
export const markPayoutFailed = async (client, actor, payoutId, { reason }) => {
  const locked = await lockStaffPayout(client, payoutId);
  assertStatus(locked.payout, ['pending', 'processing'], 'PAYOUT_NOT_OPEN');
  return changeStatus(client, actor, locked, { action: 'payout.mark_failed', to: 'failed', reason });
};

export const reversePayout = async (client, actor, payoutId, { reason }) => {
  const locked = await lockStaffPayout(client, payoutId);
  assertStatus(locked.payout, ['paid'], 'PAYOUT_NOT_PAID');
  return changeStatus(client, actor, locked, { action: 'payout.reverse', to: 'reversed', reason });
};
