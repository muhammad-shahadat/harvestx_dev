import { POLICY_KINDS } from '@/features/orders/orderPolicies';

/** The two policy kinds a buyer reads before paying (the backend's BUYER_POLICY_KINDS). */
export const BUYER_POLICY_KINDS = POLICY_KINDS.filter((kind) => kind !== 'settlement');

/** The versions a payment names, one integer per buyer kind; null when the order has no text for one of them. */
export function buyerPolicyVersions(policies) {
  if (!policies || BUYER_POLICY_KINDS.some((kind) => !policies[kind])) return null;
  return Object.fromEntries(BUYER_POLICY_KINDS.map((kind) => [kind, policies[kind].version]));
}

const sessionKey =(merchantRef) => `payment:${merchantRef}`;

/**
 * Remembers what the payment page shows between the checkout and the gateway page. `sessionStorage` is per tab and
 * holds no secret: the reference, the amount the server set, the currency and the order. A browser that blocks
 * storage just loses these lines.
 */
export function savePaymentSession(entry) {
  try {
    sessionStorage.setItem(sessionKey(entry.merchant_ref), JSON.stringify(entry));
  } catch {
    // Storage blocked or full: the payment page works without it.
  }
}

/** The saved entry for a payment reference, or null when it is missing or unreadable. */
export function readPaymentSession(merchantRef) {
  try {
    const raw = sessionStorage.getItem(sessionKey(merchantRef));
    const entry = raw ? JSON.parse(raw) : null;
    return entry && typeof entry === 'object' ? entry : null;
  } catch {
    return null;
  }
}

export function clearPaymentSession(merchantRef) {
  try {
    sessionStorage.removeItem(sessionKey(merchantRef));
  } catch {
    // Nothing to clear.
  }
}

/** The entry to save after a payment started: `payment` is the server's attempt, `checkout` the data the buyer paid on. */
export function paymentSessionEntry(payment, checkout) {
  return {
    merchant_ref: payment.merchant_ref,
    amount: payment.amount,
    currency: payment.currency,
    order_id: checkout.order_id,
    order_number: checkout.order_number,
  };
}

/**
 * Goes to the gateway's address. The same origin navigates inside the app by path; any other origin leaves the app
 * with `assign` (a full page load). An address that cannot be read is treated as another origin.
 *
 * @param {string} url `redirect_url` from the server
 * @param {{ navigate: (path: string) => void, assign?: (url: string) => void, origin?: string }} options
 */
export function followRedirect(
  url,
  { navigate, assign = (target) => window.location.assign(target), origin = window.location.origin },
) {
  let parsed = null;
  try {
    parsed = new URL(url, origin);
  } catch {
    parsed = null;
  }
  if (parsed && parsed.origin === origin) {
    navigate(`${parsed.pathname}${parsed.search}${parsed.hash}`);
  } else {
    assign(url);
  }
}

/** Outcomes of POST /payments/:id/verify. */
export const OUTCOME = Object.freeze({
  APPLIED: 'applied',
  DUPLICATE: 'duplicate',
  PENDING: 'pending',
  CLOSED: 'closed',
  LATE: 'late',
  IGNORED: 'ignored',
});

/** What the result page shows. */
export const RESULT_VIEW = Object.freeze({
  PAID: 'paid',
  PENDING: 'pending',
  CLOSED: 'closed',
  LATE: 'late',
  REFUNDED: 'refunded',
});

const PAID_STATUSES = ['paid', 'partially_refunded'];

/**
 * Which result to show for a verify answer. Success is read from the order's payment status, never from the outcome
 * alone; `late` wins because that attempt did not pay the order. `ignored` (nothing changed) falls back to the
 * order's payment status.
 */
export function resultView({ outcome, order }) {
  const paymentStatus = order?.payment_status;
  if (outcome === OUTCOME.LATE) return RESULT_VIEW.LATE;
  if (PAID_STATUSES.includes(paymentStatus)) return RESULT_VIEW.PAID;
  if (paymentStatus === 'refunded') return RESULT_VIEW.REFUNDED;
  if (outcome === OUTCOME.PENDING || paymentStatus === 'pending') return RESULT_VIEW.PENDING;
  return RESULT_VIEW.CLOSED;
}

/** The result is settled: nothing more to wait for, so the saved entry can go. */
export const isFinalView = (view) => view !== RESULT_VIEW.PENDING;
