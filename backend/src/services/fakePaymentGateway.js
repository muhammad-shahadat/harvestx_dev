// API_PLAN decision 3: a stand-in for the payment provider until one is chosen. It lives in this
// process: it takes no money, makes no network call and needs no keys. Its sessions are kept in
// memory, so a restart forgets them, and it is refused in production (config/env.js).
//
// It implements the same small interface a real provider will (paymentGatewayService.js):
//   startPayment({ merchantRef, amount, currency, customerRef }) -> { redirectUrl }
//   lookupPayment(merchantRef) -> { status, merchantRef, providerTxnId, amount, currency, raw }
//   parseWebhook({ body }) -> { eventId, merchantRef, payload }
// The webhook only says which payment changed. What happened is always read back with
// lookupPayment, so a forged callback can make the server ask, but never decide (FR-24a).
import { randomUUID } from 'node:crypto';

export const FAKE_GATEWAY_NAME = 'fake';

// What the buyer can do on the provider's page.
export const FAKE_OUTCOMES = ['succeeded', 'failed', 'cancelled'];

const TEXT_ID = /^[A-Za-z0-9_-]{1,100}$/;

const sessions = new Map();
let unavailable = false;

const assertAvailable = () => {
  if (unavailable) {
    throw new Error('The fake gateway is set to be unavailable');
  }
};

export const createFakeGateway = ({ appUrl }) => ({
  name: FAKE_GATEWAY_NAME,

  async startPayment({ merchantRef, amount, currency, customerRef }) {
    assertAvailable();
    sessions.set(merchantRef, {
      merchantRef,
      amount,
      currency,
      customerRef,
      status: 'pending',
      providerTxnId: null,
      // What the buyer was charged; a test may make it differ from what was asked.
      chargedAmount: amount,
      chargedCurrency: currency,
    });
    // A page of the frontend that stands in for the provider's checkout. In development it calls
    // POST /api/v1/fake-gateway/sessions/:merchant_ref/complete.
    return { redirectUrl: `${appUrl}/payments/fake/${encodeURIComponent(merchantRef)}` };
  },

  async lookupPayment(merchantRef) {
    assertAvailable();
    const session = sessions.get(merchantRef);
    if (!session) {
      return { status: 'not_found', merchantRef, raw: { gateway: FAKE_GATEWAY_NAME } };
    }
    return {
      status: session.status,
      merchantRef: session.merchantRef,
      providerTxnId: session.providerTxnId,
      amount: session.chargedAmount,
      currency: session.chargedCurrency,
      redirectUrl:
        session.status === 'pending'
          ? `${appUrl}/payments/fake/${encodeURIComponent(merchantRef)}`
          : null,
      raw: {
        gateway: FAKE_GATEWAY_NAME,
        status: session.status,
        transaction_id: session.providerTxnId,
        amount: session.chargedAmount,
        currency: session.chargedCurrency,
      },
    };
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

// --- Controls: the buyer's actions on the provider's page, and test switches ---------------------

// The buyer finishes on the provider's page. `customerRef` must be the one the payment was
// started for; anyone else is told it does not exist. `amount` and `currency` stand for a provider
// that charged something else, to exercise the mismatch check (FR-24a).
export const completeFakePayment = (
  merchantRef,
  { outcome, customerRef, amount = null, currency = null },
) => {
  const session = sessions.get(merchantRef);
  if (!session || (customerRef !== undefined && session.customerRef !== customerRef)) {
    return null;
  }
  if (session.status !== 'pending') {
    return { ...session, changed: false };
  }
  session.status = outcome;
  if (outcome === 'succeeded') {
    session.providerTxnId = `FAKE-${randomUUID()}`;
    session.chargedAmount = amount ?? session.amount;
    session.chargedCurrency = currency ?? session.currency;
  }
  return { ...session, changed: true };
};

export const fakeSessionOf = (merchantRef) => {
  const session = sessions.get(merchantRef);
  return session ? { ...session } : null;
};

// For tests: every call fails as if the provider could not be reached.
export const setFakeGatewayUnavailable = (value) => {
  unavailable = value;
};

export const resetFakeGateway = () => {
  sessions.clear();
  unavailable = false;
};
