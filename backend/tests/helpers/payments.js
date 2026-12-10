import { api } from './index.js';
import { query } from './auth.js';
import { as } from './data.js';
import { acceptAs } from './aggregation.js';
import { planBody, putPlan } from './delivery.js';
import { orderBody, placeOrder } from './orders.js';
import { withTx } from '../../src/config/db.js';
import { completeFakeSession } from '../../src/services/fakePaymentGateway.js';

// Step 16: payments through the fake gateway (API_PLAN decision 3). Nothing here reaches a real
// provider: the gateway is an in-process stand-in that keeps its state in the test database, set
// by setupEnv.js.

// An order ready to pay: requested, accepted and planned. Returns the order as the buyer sees it.
export const readyOrder = async (world, listing, operator, overrides = {}) => {
  const order = await placeOrder(world.buyer, orderBody(listing.id, world.buyerAddressId, overrides));
  const accepted = await acceptAs(world.farmer, order.id, world.versions);
  if (accepted.status !== 200) {
    throw new Error(`Order was not accepted: ${accepted.status} ${JSON.stringify(accepted.body)}`);
  }
  const planned = await putPlan(operator, order.id, planBody());
  if (planned.status !== 200) {
    throw new Error(`Order was not planned: ${planned.status} ${JSON.stringify(planned.body)}`);
  }
  return order;
};

export const checkoutOf = async (buyer, orderId) =>
  (await as(buyer, 'get', `/orders/${orderId}/checkout`)).body.payload;

// What the buyer confirms: the terms version and the policy versions they read (FR-23d).
export const payBody = async (world, orderId, overrides = {}) => {
  const checkout = await checkoutOf(world.buyer, orderId);
  return {
    snapshot_version: checkout.snapshot_version,
    policy_versions: {
      cancellation: world.versions.cancellation,
      adjustment: world.versions.adjustment,
    },
    ...overrides,
  };
};

export const startPayment = (user, orderId, body) =>
  as(user, 'post', `/orders/${orderId}/payments`).send(body);

// Starts a payment and fails the test setup if it was not started.
export const startPaid = async (world, orderId) => {
  const res = await startPayment(world.buyer, orderId, await payBody(world, orderId));
  if (res.status !== 201) {
    throw new Error(`Payment was not started: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.payload.payment;
};

// The buyer on the provider's page. `outcome` is the provider status (succeeded, failed,
// cancelled); `options.amount` or `options.currency` make the fake charge something else (FR-24a).
export const finishAtGateway = async (payment, outcome, options = {}) => {
  const [{ buyer_id: buyerId }] = await query(
    'SELECT o.buyer_id FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.id = $1',
    [payment.id],
  );
  return withTx((client) =>
    completeFakeSession(client, { actorId: buyerId, ip: null }, payment.merchant_ref, {
      status: outcome,
      ...options,
    }),
  );
};

export const verify = (user, paymentId) => as(user, 'post', `/payments/${paymentId}/verify`);

export const webhook = (body, provider = 'fake') =>
  api().post(`/api/v1/payments/webhooks/${provider}`).send(body);

export const paymentsOf = (orderId) =>
  query(
    `SELECT id, attempt_no, merchant_ref, provider_txn_id, amount, currency, status, is_late,
            late_resolution, verified_at, raw_verification
       FROM payments WHERE order_id = $1 ORDER BY attempt_no`,
    [orderId],
  );

export const invoicesOf = (orderId) =>
  query(
    `SELECT id, payment_id, kind, document_number, amounts
       FROM invoices WHERE order_id = $1 ORDER BY document_number`,
    [orderId],
  );

export const eventsOf = (paymentId) =>
  query(
    `SELECT provider_event_id, processed_at, processing_error
       FROM payment_webhook_events WHERE payment_id = $1 ORDER BY id`,
    [paymentId],
  );

export const paymentHistoryOf = (orderId) =>
  query(
    `SELECT from_value, to_value, actor_type, actor_id, reason
       FROM order_status_history WHERE order_id = $1 AND status_kind = 'payment' ORDER BY id`,
    [orderId],
  );

export const orderState = async (orderId) => {
  const [row] = await query(
    `SELECT order_status, payment_status, paid_at, aggregation_pool_id
       FROM orders WHERE id = $1`,
    [orderId],
  );
  return row;
};

export const acknowledgementsOf = (userId, orderId) =>
  query(
    `SELECT policy_kind, policy_version FROM policy_acknowledgements
      WHERE user_id = $1 AND order_id = $2 ORDER BY policy_kind`,
    [userId, orderId],
  );

export const paymentNotices = (userId, type, paymentId) =>
  query(
    `SELECT params FROM notifications
      WHERE user_id = $1 AND type = $2 AND entity_type = 'payment' AND entity_id = $3`,
    [userId, type, paymentId],
  );

export const setListingStock = (listingId, quantity) =>
  query('UPDATE listings SET available_quantity = $2 WHERE id = $1', [listingId, quantity]);

// Decision 5 happens in step 18 (an approved excess quantity writes a larger snapshot). Until
// then a test writes that snapshot itself: the same terms with a higher total.
export const raiseTotal = async (orderId, extra) => {
  const [current] = await query(
    'UPDATE order_snapshots SET is_current = false WHERE order_id = $1 AND is_current RETURNING id',
    [orderId],
  );
  const [created] = await query(
    `INSERT INTO order_snapshots (
       order_id, version, crop_id, crop_name_bn, crop_name_en, variety, description,
       farmer_grade, photo_storage_key, packaging, unit_code, unit_kg_equivalent, quantity,
       quantity_kg, unit_price, subtotal, delivery_charge, platform_charge, discount, promotion_id,
       total_payable, commission_rate, delivery_address, requested_delivery_date,
       cancellation_policy_version, adjustment_policy_version, settlement_policy_version,
       quantity_tolerance_pct, settings_used, created_by)
     SELECT order_id, version + 1, crop_id, crop_name_bn, crop_name_en, variety, description,
            farmer_grade, photo_storage_key, packaging, unit_code, unit_kg_equivalent, quantity,
            quantity_kg, unit_price, subtotal + $2::numeric, delivery_charge, platform_charge,
            discount, promotion_id, total_payable + $2::numeric, commission_rate,
            delivery_address, requested_delivery_date, cancellation_policy_version,
            adjustment_policy_version, settlement_policy_version, quantity_tolerance_pct,
            settings_used, created_by
       FROM order_snapshots WHERE id = $1
     RETURNING id, version`,
    [current.id, extra],
  );
  await query('UPDATE orders SET current_snapshot_id = $2 WHERE id = $1', [orderId, created.id]);
  return created.version;
};
