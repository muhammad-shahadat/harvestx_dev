import { testName } from './index.js';
import { query } from './auth.js';
import { as } from './data.js';

// Step 15: delivery plans and checkout.

const HOUR = 60 * 60 * 1000;
const inHours = (hours) => new Date(Date.now() + hours * HOUR).toISOString();

// A valid plan: pickup tomorrow morning, delivery the same afternoon.
export const planBody = (overrides = {}) => ({
  delivery_charge: '150.00',
  pickup_window_start: inHours(24),
  pickup_window_end: inHours(28),
  delivery_window_start: inHours(26),
  delivery_window_end: inHours(32),
  ...overrides,
});

export const putPlan = (user, orderId, body = planBody()) =>
  as(user, 'put', `/logistics/orders/${orderId}/delivery-plan`).send(body);

export const getCheckout = (user, orderId) => as(user, 'get', `/orders/${orderId}/checkout`);

// The queues are shared by every test file and orders are never deleted, so a test looks for its
// own order page by page instead of assuming it is on the first one.
export const findInStage = async (user, stage, orderId) => {
  for (let page = 1; ; page += 1) {
    const res = await as(user, 'get', `/logistics/orders?stage=${stage}&limit=100&page=${page}`);
    if (res.status !== 200) {
      throw new Error(`Queue was not read: ${res.status} ${JSON.stringify(res.body)}`);
    }
    const found = res.body.payload.items.find((item) => item.id === orderId);
    if (found || page >= res.body.payload.pagination.total_pages) {
      return found ?? null;
    }
  }
};

// Snapshots that used a promotion point at it, and snapshots are never deleted, so promotions are
// switched off after the test instead (see stopPromotions).
export const createPromotion = async (adminId, fields) => {
  const [row] = await query(
    `INSERT INTO promotions (name, kind, value, starts_at, ends_at, district_id, crop_id,
                             min_subtotal, created_by)
     VALUES ($1, $2, $3, now() - interval '1 hour', now() + interval '1 day', $4, $5, $6, $7)
     RETURNING id, name, kind, value::text`,
    [
      testName('promotion'),
      fields.kind,
      fields.value,
      fields.district_id ?? null,
      fields.crop_id ?? null,
      fields.min_subtotal ?? null,
      adminId,
    ],
  );
  return row;
};

export const stopPromotions = (ids) =>
  query('UPDATE promotions SET is_active = false WHERE id = ANY($1::uuid[])', [ids]);

export const snapshotsOf = (orderId) =>
  query(
    `SELECT version, is_current, delivery_charge, discount, promotion_id, subtotal,
            platform_charge, total_payable, created_by
       FROM order_snapshots WHERE order_id = $1 ORDER BY version`,
    [orderId],
  );

export const planOf = async (orderId) => {
  const [row] = await query(
    `SELECT delivery_charge, pickup_window_start, pickup_window_end, delivery_window_start,
            delivery_window_end, set_by
       FROM order_delivery_plans WHERE order_id = $1`,
    [orderId],
  );
  return row ?? null;
};

export const deliveryHistoryOf = (orderId) =>
  query(
    `SELECT from_value, to_value, actor_type, actor_id
       FROM order_status_history WHERE order_id = $1 AND status_kind = 'delivery' ORDER BY id`,
    [orderId],
  );

// Payments arrive with step 16; tests set the payment states they need directly.
export const setPaymentState = (orderId, { orderStatus, paymentStatus }) =>
  query(
    `UPDATE orders SET order_status = coalesce($2::order_status, order_status),
                       payment_status = coalesce($3::payment_status, payment_status),
                       paid_at = CASE WHEN $3::text = 'paid' THEN now() ELSE paid_at END
      WHERE id = $1`,
    [orderId, orderStatus ?? null, paymentStatus ?? null],
  );

// An open attempt, as step 16 will start one. Payments are never deleted; the order stays anyway.
export const openPayment = (orderId) =>
  query(
    `INSERT INTO payments (order_id, attempt_no, gateway, merchant_ref, amount)
     VALUES ($1, 1, 'test_fake', $2, 1)`,
    [orderId, testName('ref')],
  );

export const endPaymentPeriod = (orderId) =>
  query(`UPDATE orders SET payment_deadline_at = now() - interval '1 hour' WHERE id = $1`, [
    orderId,
  ]);

// Exact decimal arithmetic for expected amounts, done where the server does it.
export const money = async (expression, values) => {
  const [row] = await query(`SELECT (${expression})::numeric(14,2)::text AS v`, values);
  return row.v;
};
