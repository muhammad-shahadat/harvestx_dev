// FR-31a to FR-31c, FR-36h, FR-40a, decisions 6 and 19. Every function runs inside the caller's
// transaction. The account number is encrypted before it is stored and never written to a log, an
// audit entry or a notification.
import createHttpError from 'http-errors';
import { PAYOUT_METHOD_NOTIFICATIONS } from '../config/payouts.js';
import {
  findCurrentPayoutMethod,
  findPayoutAccess,
  findPayoutMethodForStaff,
  insertPayoutMethod,
  lockPayoutMethodForStaff,
  lockPayoutMethodSecret,
  lockPayoutOwner,
  markPayoutMethodRejected,
  markPayoutMethodVerified,
  supersedePayoutMethod,
} from '../models/payoutMethodModel.js';
import { decryptField, encryptField } from '../utils/fieldCrypto.js';
import { auditChange } from './auditService.js';
import { notifyUser } from './notificationService.js';

const methodNotFound = () =>
  createHttpError(404, 'Payout method not found', { code: 'PAYOUT_METHOD_NOT_FOUND' });

const conflict = (code, message) => createHttpError(409, message, { code });

const forbidden = () => createHttpError(403, 'You may not do this', { code: 'FORBIDDEN' });

// FR-31a, FR-3h, decision 19: a farmer, or whoever was one and is still owed for an order.
// `user` is req.user.
const assertPayoutAccess = async (client, user) => {
  const access = await findPayoutAccess(client, user.id);
  if (!access.has_profile || (user.role !== 'farmer' && !access.awaiting_payment)) {
    throw forbidden();
  }
};

export const getOwnPayoutMethod = async (client, user) => {
  await assertPayoutAccess(client, user);
  const method = await findCurrentPayoutMethod(client, user.id);
  if (!method) {
    throw methodNotFound();
  }
  return method;
};

// FR-31b: any change is a new row that has to be verified again; the old one is kept as
// superseded, because payouts refer to it.
export const submitPayoutMethod = async (client, actor, user, data) => {
  await assertPayoutAccess(client, user);
  await lockPayoutOwner(client, user.id);
  const supersededId = await supersedePayoutMethod(client, user.id);
  const accountLast4 = data.accountNumber.slice(-4);
  const isBank = data.kind === 'bank';
  const id = await insertPayoutMethod(client, user.id, {
    kind: data.kind,
    provider: data.provider,
    accountName: data.accountName,
    accountNumberEnc: encryptField(data.accountNumber),
    accountLast4,
    branch: isBank ? data.branch : null,
    routingNumber: isBank ? data.routingNumber : null,
  });
  await auditChange(client, actor, {
    action: 'payout_method.submit',
    entityType: 'payout_method',
    entityId: id,
    oldValues: supersededId ? { superseded_id: supersededId } : null,
    newValues: {
      status: 'pending_verification',
      kind: data.kind,
      provider: data.provider,
      account_last4: accountLast4,
    },
  });
  return findCurrentPayoutMethod(client, user.id);
};

const decidePayoutMethod = async (client, actor, methodId, { to, action, mark, reason }) => {
  const method = await lockPayoutMethodForStaff(client, methodId);
  if (!method) {
    throw methodNotFound();
  }
  if (method.status !== 'pending_verification') {
    throw conflict(
      'PAYOUT_METHOD_NOT_PENDING',
      `This payout method is ${method.status}; only one waiting for verification can be decided`,
    );
  }
  await mark(method);
  await auditChange(client, actor, {
    action,
    entityType: 'payout_method',
    entityId: method.id,
    reason,
    oldValues: { status: method.status },
    newValues: { status: to },
  });
  await notifyUser(client, {
    userId: method.farmer_id,
    type: PAYOUT_METHOD_NOTIFICATIONS[to],
    // The table has no reason column; the farmer learns why from the notice.
    params: {
      payout_method_id: method.id,
      account_last4: method.account_last4,
      ...(to === 'rejected' && { reason }),
    },
    entityType: 'payout_method',
    entityId: method.id,
  });
  return findPayoutMethodForStaff(client, method.id);
};

// FR-31b, FR-36h.
export const verifyPayoutMethod = (client, actor, methodId, { reason }) =>
  decidePayoutMethod(client, actor, methodId, {
    to: 'verified',
    action: 'payout_method.verify',
    mark: (method) => markPayoutMethodVerified(client, method.id, actor.actorId),
    reason,
  });

export const rejectPayoutMethod = (client, actor, methodId, { reason }) =>
  decidePayoutMethod(client, actor, methodId, {
    to: 'rejected',
    action: 'payout_method.reject',
    mark: (method) => markPayoutMethodRejected(client, method.id),
    reason,
  });

// FR-31c, FR-32a, FR-36h, decision 6: the one place the full number is returned. The caller sends
// it only after this transaction, and with it the audit entry, has committed.
export const revealAccountNumber = async (client, actor, methodId, { reason }) => {
  const method = await lockPayoutMethodSecret(client, methodId);
  if (!method) {
    throw methodNotFound();
  }
  if (method.status === 'superseded') {
    throw conflict('PAYOUT_METHOD_SUPERSEDED', 'This payout method has been replaced');
  }
  const { account_number_enc: encrypted, ...shown } = method;
  const accountNumber = decryptField(encrypted);
  await auditChange(client, actor, {
    action: 'payout_method.account_number_access',
    entityType: 'payout_method',
    entityId: method.id,
    reason,
    newValues: { farmer_id: method.farmer_id, account_last4: method.account_last4 },
  });
  return { ...shown, account_number: accountNumber };
};
