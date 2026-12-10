// API_PLAN decision 3: a stand-in for the payment provider until one is chosen. It takes no money,
// makes no network call and needs no keys. Production runs it only with ALLOW_FAKE_PAYMENTS=true
// (config/env.js).
//
// It keeps nothing in memory: what it was asked and what the buyer chose on its page are read
// back from the database (fakeGatewayModel.js), so a payment started before a restart can still
// be completed and verified after it. Payments, invoices and receipts look exactly as they will
// with a real provider.
//
// It implements the same small interface a real provider will (paymentGatewayService.js):
//   startPayment({ merchantRef, amount, currency, customerRef }) -> { redirectUrl }
//   lookupPayment(merchantRef) -> { status, merchantRef, providerTxnId, amount, currency, raw }
//   parseWebhook({ body }) -> { eventId, merchantRef, payload }
//   refundPayment({ refundRef, merchantRef, providerTxnId, amount, currency })
//     -> { status: 'processed' | 'failed' | 'pending', providerRefundRef, failureReason }
// The webhook only says which payment changed. What happened is always read back with
// lookupPayment, so a forged callback can make the server ask, but never decide (FR-24a).
//
// The gateway calls are made between the controller's transactions, never inside one, so each
// read here opens its own.
import { randomBytes } from 'node:crypto';
import { withTx } from '../config/db.js';
import {
  FAKE_OUTCOME_ACTION,
  findFakeOutcome,
  findFakeRefund,
  findFakeSession,
  fitsFakeCapture,
  insertFakeRefund,
  lockBuyerFakeSession,
  lockFakeSession,
} from '../models/fakeGatewayModel.js';
import { compareDecimal } from '../utils/decimalText.js';
import { auditChange } from './auditService.js';

export const FAKE_GATEWAY_NAME = 'fake';

// What the buyer can choose on the provider's page, and the provider status each one gives.
export const FAKE_OUTCOMES = Object.freeze({
  success: 'succeeded',
  failure: 'failed',
  cancelled: 'cancelled',
});

const TEXT_ID = /^[A-Za-z0-9_-]{1,100}$/;

// Only test switches; they are not state a restart has to keep.
let unavailable = false;
let refundsDeclined = false;

const assertAvailable = () => {
  if (unavailable) {
    throw new Error('The fake gateway is set to be unavailable');
  }
};

const pageUrl = (appUrl, merchantRef) => `${appUrl}/payments/fake/${encodeURIComponent(merchantRef)}`;

// A transaction id in the shape providers use: no prefix that would mark it as simulated on a
// receipt. 64 random bits keep payments.provider_txn_id unique.
const newProviderTxnId = () => randomBytes(8).toString('hex').toUpperCase();

// The provider's view of one attempt. It has a session once it was handed the attempt, which the
// server records by moving the payment from `initiated` to `pending`; an attempt that never got
// that far, or that the server closed before anyone finished it, is unknown to the provider.
const providerStatus = (session, outcome) => {
  if (outcome) {
    return outcome.status;
  }
  return session.status === 'pending' ? 'pending' : 'not_found';
};

const newProviderRefundRef = () => `RF${randomBytes(8).toString('hex').toUpperCase()}`;

const refundAnswer = (outcome) => ({
  status: outcome.status,
  providerRefundRef: outcome.provider_refund_ref,
  failureReason: outcome.failure_reason,
});

// A refund goes back on the money the provider took for this payment, and never beyond it.
const decideFakeRefund = async (client, session, { merchantRef, amount, currency }) => {
  const captured = await findFakeOutcome(client, session.id);
  const refuse = (reason) => ({
    status: 'failed',
    provider_refund_ref: null,
    failure_reason: reason,
    merchant_ref: merchantRef,
    amount,
    currency,
  });
  if (refundsDeclined) {
    return refuse('declined_by_provider');
  }
  if (captured?.status !== 'succeeded' || captured.currency !== currency) {
    return refuse('payment_not_captured');
  }
  if (!(await fitsFakeCapture(client, merchantRef, captured.amount, amount))) {
    return refuse('amount_above_captured');
  }
  return {
    status: 'processed',
    provider_refund_ref: newProviderRefundRef(),
    failure_reason: null,
    merchant_ref: merchantRef,
    amount,
    currency,
  };
};

export const createFakeGateway = ({ appUrl }) => ({
  name: FAKE_GATEWAY_NAME,

  async startPayment({ merchantRef, amount, currency, customerRef }) {
    assertAvailable();
    const session = await withTx((client) =>
      findFakeSession(client, FAKE_GATEWAY_NAME, merchantRef),
    );
    // The provider takes exactly the attempt the server committed, for exactly its buyer and
    // amount; anything else is a bug in the caller, and the attempt is closed as failed.
    if (
      !session ||
      session.buyer_id !== customerRef ||
      session.currency !== currency ||
      compareDecimal(session.amount, amount) !== 0
    ) {
      throw new Error('The fake gateway was asked for a payment that does not match the attempt');
    }
    // A page of the frontend that stands in for the provider's checkout. It calls
    // POST /api/v1/fake-gateway/sessions/:merchant_ref/complete.
    return { redirectUrl: pageUrl(appUrl, merchantRef) };
  },

  async lookupPayment(merchantRef) {
    assertAvailable();
    const { session, outcome } = await withTx(async (client) => {
      const found = await findFakeSession(client, FAKE_GATEWAY_NAME, merchantRef);
      return { session: found, outcome: found && (await findFakeOutcome(client, found.id)) };
    });
    const status = session ? providerStatus(session, outcome) : 'not_found';
    if (status === 'not_found') {
      return { status, merchantRef, raw: { gateway: FAKE_GATEWAY_NAME, status } };
    }
    const providerTxnId = outcome?.provider_txn_id ?? null;
    const charged = {
      amount: outcome?.amount ?? session.amount,
      currency: outcome?.currency ?? session.currency,
    };
    return {
      status,
      merchantRef: session.merchant_ref,
      providerTxnId,
      amount: charged.amount,
      currency: charged.currency,
      redirectUrl: status === 'pending' ? pageUrl(appUrl, merchantRef) : null,
      raw: {
        gateway: FAKE_GATEWAY_NAME,
        status,
        transaction_id: providerTxnId,
        amount: charged.amount,
        currency: charged.currency,
      },
    };
  },

  // FR-25a. Idempotent on `refundRef`, as providers are: the first answer for a reference is
  // kept and repeated, so a retry or a parallel request never refunds twice.
  async refundPayment({ refundRef, merchantRef, amount, currency }) {
    assertAvailable();
    return withTx(async (client) => {
      const session = await lockFakeSession(client, FAKE_GATEWAY_NAME, merchantRef);
      if (!session) {
        throw new Error('The fake gateway was asked to refund a payment it never took');
      }
      const earlier = await findFakeRefund(client, refundRef);
      if (earlier) {
        return refundAnswer(earlier);
      }
      const outcome = await decideFakeRefund(client, session, { merchantRef, amount, currency });
      await insertFakeRefund(client, refundRef, outcome);
      return refundAnswer(outcome);
    });
  },

  // Returns null when the body is not one of this gateway's callbacks.
  parseWebhook({ body }) {
    const eventId = body?.event_id;
    const merchantRef = body?.merchant_ref;
    if (typeof eventId !== 'string' || !TEXT_ID.test(eventId)) {
      return null;
    }
    if (typeof merchantRef !== 'string' || !TEXT_ID.test(merchantRef)) {
      return null;
    }
    // Only the two ids are kept, never anything else the caller sent.
    return { eventId, merchantRef, payload: { event_id: eventId, merchant_ref: merchantRef } };
  },
});

// --- The buyer's action on the provider's page ----------------------------------------------------

// The buyer finishes on the provider's page; runs in the caller's transaction. `actor.actorId`
// must be the buyer the payment was started for: anyone else, or an attempt the provider never
// took, gives null (404). The first outcome stays; repeating it changes nothing. `status` is a
// provider status (FAKE_OUTCOMES values). `amount` and `currency` are for tests only: a provider
// that charged something else, to exercise the mismatch check (FR-24a).
export const completeFakeSession = async (
  client,
  actor,
  merchantRef,
  { status, amount = null, currency = null },
) => {
  const session = await lockBuyerFakeSession(client, actor.actorId, FAKE_GATEWAY_NAME, merchantRef);
  if (!session) {
    return null;
  }
  const earlier = await findFakeOutcome(client, session.id);
  if (earlier) {
    return {
      merchantRef: session.merchant_ref,
      status: earlier.status,
      providerTxnId: earlier.provider_txn_id,
      changed: false,
    };
  }
  if (session.status !== 'pending') {
    return null;
  }
  const outcome = {
    status,
    provider_txn_id: status === 'succeeded' ? newProviderTxnId() : null,
    amount: status === 'succeeded' ? (amount ?? session.amount) : session.amount,
    currency: status === 'succeeded' ? (currency ?? session.currency) : session.currency,
  };
  await auditChange(client, actor, {
    action: FAKE_OUTCOME_ACTION,
    entityType: 'payment',
    entityId: session.id,
    newValues: outcome,
  });
  return {
    merchantRef: session.merchant_ref,
    status: outcome.status,
    providerTxnId: outcome.provider_txn_id,
    changed: true,
  };
};

// --- Test switches --------------------------------------------------------------------------------

// Every gateway call fails as if the provider could not be reached.
export const setFakeGatewayUnavailable = (value) => {
  unavailable = value;
};

// Every new refund is turned down by the provider.
export const setFakeRefundsDeclined = (value) => {
  refundsDeclined = value;
};

export const resetFakeGateway = () => {
  unavailable = false;
  refundsDeclined = false;
};
