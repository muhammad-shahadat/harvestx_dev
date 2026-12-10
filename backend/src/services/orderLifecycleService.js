// FR-19e, FR-20b to FR-20g, FR-22a, FR-22b, FR-22f, FR-2f, FR-36e: what happens to an order after
// it is requested. Every function runs inside the caller's transaction, locks the order row
// first (after its aggregation pool, when it has one), and takes the acting user's id from
// req.user.
//
// An agreed order waits for its district total or goes to payment (aggregationService.js).
import createHttpError from 'http-errors';
import { ORDER_NOTIFICATIONS, POLICY_KINDS, PRE_PAYMENT_STATUSES } from '../config/orders.js';
import {
  closeChangeProposal,
  closePendingProposals,
  insertChangeProposal,
  lockPendingProposal,
} from '../models/orderChangeProposalModel.js';
import {
  STAFF_SCOPE,
  isDeliveryDateAllowed,
  lockBuyerOrder,
  lockFarmerOrder,
  lockOrderForStaff,
  lockPartyOrder,
  markChangesProposed,
  setOrderStatus,
} from '../models/orderModel.js';
import {
  insertNextSnapshot,
  pointToSnapshot,
  retireCurrentSnapshot,
} from '../models/orderSnapshotModel.js';
import { insertStatusChange } from '../models/orderStatusHistoryModel.js';
import { insertPolicyAcknowledgements } from '../models/policyAcknowledgementModel.js';
import {
  findOrderListing,
  releaseOrderReservation,
  reserveOrderStock,
} from '../models/stockReservationModel.js';
import { PAID_PAYMENT_STATUSES } from '../config/refunds.js';
import { compareDecimal } from '../utils/decimalText.js';
import { leavePool, lockOrderWithPool, settleAgreedOrder } from './aggregationService.js';
import { auditChange } from './auditService.js';
import { cancelPaidOrderAsStaff } from './cancellationRequestService.js';
import { notifyUser } from './notificationService.js';
import { maskOrderReason } from './orderNoteService.js';
import { getOrder, getOrderForStaff } from './orderService.js';

const UNAVAILABLE_LISTING_STATUSES = ['archived', 'removed'];
const RESTRICTED_ACCOUNT_STATUSES = ['suspended', 'banned'];

const orderNotFound = () =>
  createHttpError(404, 'Order not found', { code: 'ORDER_NOT_FOUND' });

const conflict = (code, message) => createHttpError(409, message, { code });

const refuse = (code, message, field) =>
  createHttpError(422, message, { code, errors: [{ field, message }] });

const party = (userId) => ({ partyId: userId });

const notifyAboutOrder = (client, userId, type, order, params = {}) =>
  notifyUser(client, {
    userId,
    type,
    params: { order_id: order.id, order_number: order.order_number, ...params },
    entityType: 'order',
    entityId: order.id,
  });

const recordStatus = (client, order, { from, to, actorId, reason = null }) =>
  insertStatusChange(client, {
    orderId: order.id,
    kind: 'order',
    from,
    to,
    actorType: 'user',
    actorId,
    reason,
  });

// FR-20b, FR-20c: the farmer answers a request only within the acceptance period. The expiry job
// may not have run yet, so the deadline is checked here too.
const assertAwaitingResponse = (order) => {
  if (order.order_status !== 'requested') {
    throw conflict('ORDER_NOT_AWAITING_RESPONSE', 'This order is no longer waiting for an answer');
  }
  if (!order.within_acceptance_period) {
    throw conflict('ORDER_RESPONSE_PERIOD_ENDED', 'The time to answer this order has ended');
  }
};

// FR-22a, FR-28g, FR-31f: the farmer must have seen the versions this order is under.
const checkPolicyVersions = (order, versions) => {
  const wrong = POLICY_KINDS.filter((kind) => versions[kind] !== order[`${kind}_policy_version`]);
  if (wrong.length > 0) {
    throw createHttpError(422, 'Read the policies of this order before answering it', {
      code: 'POLICY_VERSION_MISMATCH',
      errors: wrong.map((kind) => ({
        field: `policy_versions.${kind}`,
        message: `This order is under version ${order[`${kind}_policy_version`]}`,
      })),
    });
  }
};

const ackPolicies = (client, userId, order) =>
  insertPolicyAcknowledgements(
    client,
    userId,
    order.id,
    Object.fromEntries(POLICY_KINDS.map((kind) => [kind, order[`${kind}_policy_version`]])),
  );

const assertListingAvailable = (listing) => {
  if (!listing || UNAVAILABLE_LISTING_STATUSES.includes(listing.status)) {
    throw conflict('LISTING_UNAVAILABLE', 'The listing of this order is no longer available');
  }
};

// FR-20e, FR-20f. A failure throws, so the whole transaction, status change included, rolls back.
const reserveOrFail = async (client, partyId, order) => {
  if (await reserveOrderStock(client, partyId, order.id)) {
    return;
  }
  const listing = await findOrderListing(client, partyId, order.id);
  assertListingAvailable(listing);
  throw conflict(
    'STOCK_UNAVAILABLE',
    `Only ${listing.available_quantity} is left in stock, not enough for this order`,
  );
};

// FR-20b, FR-20e, FR-20f, FR-19e, FR-17, decision 15.
export const acceptOrder = async (client, farmerId, orderId, { policyVersions }) => {
  const order = await lockFarmerOrder(client, farmerId, orderId);
  if (!order) {
    throw orderNotFound();
  }
  assertAwaitingResponse(order);
  checkPolicyVersions(order, policyVersions);

  const outcome = await settleAgreedOrder(client, party(farmerId), order, {
    from: 'requested',
    actorId: farmerId,
    reserve: () => reserveOrFail(client, farmerId, order),
  });
  await ackPolicies(client, farmerId, order);
  await notifyAboutOrder(client, order.buyer_id, ORDER_NOTIFICATIONS.accepted, order, {
    order_status: outcome.orderStatus,
    payment_deadline_at: outcome.paymentDeadline,
  });
  return getOrder(client, farmerId, order.id);
};

// FR-20b. Open to a farmer whose verification was withdrawn or who is suspended: they may still
// turn a request down (decision 15, decision 19).
export const rejectOrder = async (client, farmerId, orderId, { reason }) => {
  const order = await lockFarmerOrder(client, farmerId, orderId);
  if (!order) {
    throw orderNotFound();
  }
  assertAwaitingResponse(order);

  const masked = await maskOrderReason(client, farmerId, order.id, reason);
  await setOrderStatus(client, party(farmerId), order.id, { from: 'requested', to: 'rejected' });
  await recordStatus(client, order, {
    from: 'requested',
    to: 'rejected',
    actorId: farmerId,
    reason: masked.text,
  });
  await notifyAboutOrder(client, order.buyer_id, ORDER_NOTIFICATIONS.rejected, order);
  return { order: await getOrder(client, farmerId, order.id), wasMasked: masked.wasMasked };
};

// Only what differs from the current terms is proposed.
const changedTerms = (order, data) => {
  const differs = (value, current) =>
    value !== undefined && value !== null && compareDecimal(value, current) !== 0;
  return {
    quantity: differs(data.quantity, order.quantity) ? data.quantity : null,
    unitPrice: differs(data.unit_price, order.unit_price) ? data.unit_price : null,
    deliveryDate:
      data.delivery_date && data.delivery_date !== order.requested_delivery_date
        ? data.delivery_date
        : null,
  };
};

// FR-20b, FR-20d. No stock is held until the buyer confirms (FR-20e). The farmer's own minimum
// purchase quantity is theirs to waive, so it is not checked here.
export const proposeChanges = async (client, farmerId, orderId, data) => {
  const order = await lockFarmerOrder(client, farmerId, orderId);
  if (!order) {
    throw orderNotFound();
  }
  assertAwaitingResponse(order);
  checkPolicyVersions(order, data.policyVersions);

  const changes = changedTerms(order, data);
  if (Object.values(changes).every((value) => value === null)) {
    throw refuse('NO_CHANGES', 'The proposal is the same as the current terms', '');
  }
  const listing = await findOrderListing(client, farmerId, order.id);
  assertListingAvailable(listing);
  if (changes.quantity && compareDecimal(changes.quantity, listing.available_quantity) > 0) {
    throw refuse(
      'QUANTITY_ABOVE_STOCK',
      `Only ${listing.available_quantity} is available`,
      'quantity',
    );
  }
  if (
    changes.deliveryDate &&
    !(await isDeliveryDateAllowed(client, changes.deliveryDate, listing.availability_date))
  ) {
    throw refuse(
      'DELIVERY_DATE_TOO_EARLY',
      `The delivery date cannot be before today or before ${listing.availability_date}`,
      'delivery_date',
    );
  }

  const proposal = await insertChangeProposal(client, farmerId, order.id, changes);
  await markChangesProposed(client, farmerId, order.id, proposal.id);
  await ackPolicies(client, farmerId, order);
  await recordStatus(client, order, {
    from: 'requested',
    to: 'changes_proposed',
    actorId: farmerId,
  });
  await notifyAboutOrder(client, order.buyer_id, ORDER_NOTIFICATIONS.changesProposed, order, {
    proposal_id: proposal.id,
    deadline_at: proposal.deadline_at,
  });
  return getOrder(client, farmerId, order.id);
};

// The buyer answers the proposal they were shown, while the confirmation period runs (FR-20d).
const lockProposalToAnswer = async (client, buyerId, orderId, proposalId) => {
  const order = await lockBuyerOrder(client, buyerId, orderId);
  if (!order) {
    throw orderNotFound();
  }
  const proposal =
    order.order_status === 'changes_proposed'
      ? await lockPendingProposal(client, buyerId, order.id)
      : null;
  if (!proposal) {
    throw conflict('NO_PENDING_CHANGES', 'This order has no changes waiting for an answer');
  }
  if (proposal.id !== proposalId) {
    throw conflict(
      'CHANGE_PROPOSAL_MISMATCH',
      'These are not the changes waiting for an answer; reload the order',
    );
  }
  if (!proposal.is_open) {
    throw conflict('CHANGE_PERIOD_ENDED', 'The time to answer these changes has ended');
  }
  return { order, proposal };
};

// FR-20d, FR-20e, FR-21a, FR-19e, FR-17a: the agreed terms become a new snapshot version, the
// stock is reserved for them, and the order counts toward its district total.
export const confirmChanges = async (client, buyerId, orderId, { proposalId }) => {
  const { order, proposal } = await lockProposalToAnswer(client, buyerId, orderId, proposalId);

  await retireCurrentSnapshot(client, party(buyerId), order.id);
  const snapshot = await insertNextSnapshot(client, buyerId, order.id, {
    quantity: proposal.quantity,
    unitPrice: proposal.unit_price,
    deliveryDate: proposal.delivery_date,
    createdBy: buyerId,
  });
  if (!snapshot) {
    throw refuse('ORDER_TOO_LARGE', 'The order total would be too large', 'proposal_id');
  }
  await pointToSnapshot(client, party(buyerId), order.id, snapshot.id);
  await closeChangeProposal(client, party(buyerId), proposal.id, 'confirmed');
  const outcome = await settleAgreedOrder(client, party(buyerId), order, {
    from: 'changes_proposed',
    actorId: buyerId,
    // The farmer agreed to these terms when proposing them.
    acceptedAt: proposal.created_at,
    reserve: () => reserveOrFail(client, buyerId, order),
  });
  await notifyAboutOrder(client, order.farmer_id, ORDER_NOTIFICATIONS.changesConfirmed, order, {
    snapshot_version: snapshot.version,
    order_status: outcome.orderStatus,
  });
  return getOrder(client, buyerId, order.id);
};

// FR-20d: a decline ends the order.
export const declineChanges = async (client, buyerId, orderId, { proposalId, reason }) => {
  const { order, proposal } = await lockProposalToAnswer(client, buyerId, orderId, proposalId);

  const masked = await maskOrderReason(client, buyerId, order.id, reason);
  await closeChangeProposal(client, party(buyerId), proposal.id, 'declined');
  await setOrderStatus(client, party(buyerId), order.id, {
    from: 'changes_proposed',
    to: 'cancelled',
  });
  await recordStatus(client, order, {
    from: 'changes_proposed',
    to: 'cancelled',
    actorId: buyerId,
    reason: masked.text,
  });
  await notifyAboutOrder(client, order.farmer_id, ORDER_NOTIFICATIONS.changesDeclined, order);
  return { order: await getOrder(client, buyerId, order.id), wasMasked: masked.wasMasked };
};

// FR-22b: only before payment. Once money is involved it takes a cancellation request.
const assertCancellableBeforePayment = (order) => {
  if (order.payment_status === 'pending' || order.has_open_payment) {
    throw conflict('PAYMENT_IN_PROGRESS', 'A payment for this order is in progress');
  }
  if (order.payment_status !== 'unpaid') {
    throw conflict(
      'ORDER_ALREADY_PAID',
      'This order is paid; request a cancellation instead',
    );
  }
  if (!PRE_PAYMENT_STATUSES.includes(order.order_status)) {
    throw conflict('ORDER_NOT_CANCELLABLE', 'This order can no longer be cancelled');
  }
};

// FR-20g, FR-22b, FR-17f: the held stock goes back to the listing, no proposal is left waiting,
// and the order no longer counts toward its district total.
const endOrder = async (client, scope, order, actorId) => {
  await releaseOrderReservation(client, scope, order.id, { reason: 'order_cancelled', actorId });
  await closePendingProposals(client, scope, order.id, 'declined');
  await setOrderStatus(client, scope, order.id, { from: order.order_status, to: 'cancelled' });
  await leavePool(client, scope, order);
};

// FR-22b, FR-22f, FR-20g.
export const cancelOrder = async (client, userId, orderId, { reason }) => {
  const order = await lockOrderWithPool(client, party(userId), orderId, () =>
    lockPartyOrder(client, userId, orderId),
  );
  if (!order) {
    throw orderNotFound();
  }
  assertCancellableBeforePayment(order);
  // A request the farmer has not answered is turned down, not cancelled; that is also all a
  // withdrawn farmer may do with it (decision 19).
  if (order.my_role === 'farmer' && order.order_status === 'requested') {
    throw conflict('USE_REJECT', 'Reject this request instead of cancelling it');
  }

  const masked = await maskOrderReason(client, userId, order.id, reason);
  await endOrder(client, party(userId), order, userId);
  await recordStatus(client, order, {
    from: order.order_status,
    to: 'cancelled',
    actorId: userId,
    reason: masked.text,
  });
  const otherParty = order.my_role === 'buyer' ? order.farmer_id : order.buyer_id;
  await notifyAboutOrder(client, otherParty, ORDER_NOTIFICATIONS.cancelled, order, {
    cancelled_by: order.my_role,
  });
  return { order: await getOrder(client, userId, order.id), wasMasked: masked.wasMasked };
};

const assertPartyRestricted = (order) => {
  const restricted = [order.buyer_account_status, order.farmer_account_status].some((status) =>
    RESTRICTED_ACCOUNT_STATUSES.includes(status),
  );
  if (!restricted) {
    throw conflict(
      'PARTY_NOT_RESTRICTED',
      'Staff cancel only orders of a suspended or banned buyer or farmer',
    );
  }
};

// FR-2f, FR-36e, FR-22f, FR-25a: staff end an order of a suspended or banned user. A paid order is
// cancelled with a refund of the amount the administrator enters (decision 14).
export const cancelOrderAsStaff = async (
  client,
  actor,
  orderId,
  { reason, refundAmount = null, affectsProductValue = true },
) => {
  const order = await lockOrderWithPool(client, STAFF_SCOPE, orderId, () =>
    lockOrderForStaff(client, orderId),
  );
  if (!order) {
    throw orderNotFound();
  }
  if (order.order_status === 'confirmed' && PAID_PAYMENT_STATUSES.includes(order.payment_status)) {
    assertPartyRestricted(order);
    await cancelPaidOrderAsStaff(client, actor, order, {
      reason,
      refundAmount,
      affectsProductValue,
    });
    return getOrderForStaff(client, order.id);
  }
  assertCancellableBeforePayment(order);
  assertPartyRestricted(order);

  await endOrder(client, STAFF_SCOPE, order, actor.actorId);
  // The parties read the history; the reason may speak of the other party's restriction, so it
  // stays in the audit entry only.
  await recordStatus(client, order, {
    from: order.order_status,
    to: 'cancelled',
    actorId: actor.actorId,
  });
  await auditChange(client, actor, {
    action: 'order.cancel',
    entityType: 'order',
    entityId: order.id,
    reason,
    oldValues: { order_status: order.order_status },
    newValues: { order_status: 'cancelled' },
  });
  for (const userId of [order.buyer_id, order.farmer_id]) {
    await notifyAboutOrder(client, userId, ORDER_NOTIFICATIONS.cancelled, order, {
      cancelled_by: 'staff',
    });
  }
  return getOrderForStaff(client, order.id);
};
