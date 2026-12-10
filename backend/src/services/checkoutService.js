// FR-23a to FR-23d, FR-28g, FR-26d, FR-39b: what the buyer sees before paying. Read only; the
// amounts all come from the order's current snapshot, so this page and the payment (step 16)
// always agree on one recorded version.
import createHttpError from 'http-errors';
import { PRE_PAYMENT_STATUSES } from '../config/orders.js';
import { BUYER_POLICY_KINDS, PAYMENT_CURRENCY } from '../config/payments.js';
import { findBuyerCheckout } from '../models/orderModel.js';
import { findPoliciesByVersions } from '../models/policyModel.js';

// FR-39b: every amount is BDT; the client formats it with ৳.
const CURRENCY = PAYMENT_CURRENCY;

const PAID_STATUSES = ['paid', 'partially_refunded', 'refunded'];

// Stable codes, so the client can word each reason in Bengali or English.
const BLOCKS = {
  alreadyPaid: ['ALREADY_PAID', 'This order is already paid'],
  closed: ['ORDER_CLOSED', 'This order is closed'],
  awaitingFarmer: ['AWAITING_FARMER_RESPONSE', 'The farmer has not accepted this order yet'],
  changesPending: [
    'CHANGES_AWAITING_CONFIRMATION',
    'The farmer proposed changes; confirm or decline them first',
  ],
  aggregation: [
    'AGGREGATION_THRESHOLD_NOT_REACHED',
    'This order waits until enough is ordered in its district',
  ],
  periodEnded: ['PAYMENT_PERIOD_ENDED', 'The payment period of this order has ended'],
  planPending: [
    'DELIVERY_PLAN_PENDING',
    'The delivery charge and schedule have not been set yet',
  ],
};

const STATUS_BLOCKS = {
  requested: BLOCKS.awaitingFarmer,
  changes_proposed: BLOCKS.changesPending,
  awaiting_aggregation: BLOCKS.aggregation,
};

const reason = ([code, message]) => ({ code, message });

const hasPlanOf = (row) => row.has_delivery_plan && row.delivery_charge !== null;

// FR-23a: every condition must hold. A paid or closed order has one reason only; otherwise every
// missing condition is listed, so the buyer sees all that is still to come.
const blockedReasons = (row, hasPlan) => {
  if (PAID_STATUSES.includes(row.payment_status)) {
    return [reason(BLOCKS.alreadyPaid)];
  }
  if (!PRE_PAYMENT_STATUSES.includes(row.order_status)) {
    return [reason(BLOCKS.closed)];
  }
  const reasons = [];
  if (STATUS_BLOCKS[row.order_status]) {
    reasons.push(reason(STATUS_BLOCKS[row.order_status]));
  }
  // The expiry job may not have run yet.
  if (row.order_status === 'awaiting_payment' && !row.within_payment_period) {
    reasons.push(reason(BLOCKS.periodEnded));
  }
  if (!hasPlan) {
    reasons.push(reason(BLOCKS.planPending));
  }
  return reasons;
};

// FR-23b, FR-23c. The delivery line shows no amount until it is confirmed, and there is no total
// before then. A discount line exists only when a promotion applied.
const lines = (row, hasPlan) => [
  { code: 'subtotal', amount: row.subtotal },
  { code: 'delivery_charge', amount: hasPlan ? row.delivery_charge : null },
  { code: 'platform_charge', amount: row.platform_charge },
  ...(row.promotion_id
    ? [
        {
          code: 'discount',
          amount: row.discount,
          promotion: {
            id: row.promotion_id,
            name: row.promotion_name,
            kind: row.promotion_kind,
            value: row.promotion_value,
          },
        },
      ]
    : []),
];

const policiesOf = async (client, row) => {
  const wanted = BUYER_POLICY_KINDS.map((kind) => ({
    kind,
    version: row[`${kind}_policy_version`],
  })).filter((item) => item.version !== null);
  const found = new Map(
    (await findPoliciesByVersions(client, wanted)).map(({ kind, ...policy }) => [kind, policy]),
  );
  return Object.fromEntries(BUYER_POLICY_KINDS.map((kind) => [kind, found.get(kind) ?? null]));
};

// FR-23a, for POST /orders/:id/payments: the same conditions the checkout page shows. `row` is
// a findBuyerCheckout row.
export const findPaymentBlocks = (row) => blockedReasons(row, hasPlanOf(row));

// The order's buyer only (FR-40g): the farmer and anyone else get 404.
export const getCheckout = async (client, buyerId, orderId) => {
  const row = await findBuyerCheckout(client, buyerId, orderId);
  if (!row) {
    throw createHttpError(404, 'Order not found', { code: 'ORDER_NOT_FOUND' });
  }
  const hasPlan = hasPlanOf(row);
  const blocked = blockedReasons(row, hasPlan);
  return {
    order_id: row.id,
    order_number: row.order_number,
    order_status: row.order_status,
    payment_status: row.payment_status,
    // The version a payment names (step 16), so the buyer pays exactly the terms shown here.
    snapshot_version: row.snapshot_version,
    enabled: blocked.length === 0,
    blocked_reasons: blocked,
    // FR-24c: an earlier attempt is checked with the gateway before a new one starts.
    payment_in_progress: row.payment_status === 'pending' || row.has_open_payment,
    payment_deadline_at: row.payment_deadline_at,
    currency: CURRENCY,
    item: {
      crop_id: row.crop_id,
      crop_name_bn: row.crop_name_bn,
      crop_name_en: row.crop_name_en,
      variety: row.variety,
      unit_code: row.unit_code,
      quantity: row.quantity,
      unit_price: row.unit_price,
    },
    lines: lines(row, hasPlan),
    total_payable: hasPlan ? row.total_payable : null,
    // FR-26d: the buyer's own address and delivery window; the farmer's pickup window is theirs.
    delivery: {
      address: row.delivery_address,
      requested_delivery_date: row.requested_delivery_date,
      delivery_window_start: hasPlan ? row.delivery_window_start : null,
      delivery_window_end: hasPlan ? row.delivery_window_end : null,
      set_at: hasPlan ? row.delivery_plan_set_at : null,
    },
    policies: await policiesOf(client, row),
  };
};
