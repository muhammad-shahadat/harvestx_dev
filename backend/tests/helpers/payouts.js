import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { query } from './auth.js';
import { as } from './data.js';
import { acceptDelivery, deliveredOrder } from './complaints.js';

// Step 20: payout methods, settlements and payouts. Payouts are records only; nothing leaves the
// test database. The rows stay, like the orders they belong to.

export const accountNumber = () => `01${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;

export const methodBody = (overrides = {}) => ({
  kind: 'mfs',
  provider: 'test_bKash',
  account_name: 'test_account',
  account_number: accountNumber(),
  ...overrides,
});

export const submitMethod = (user, body = methodBody()) =>
  as(user, 'post', '/farmers/me/payout-method').send(body);

export const ownMethod = (user) => as(user, 'get', '/farmers/me/payout-method');

export const decideMethod = (admin, methodId, action, body = { reason: 'test_reason checked' }) =>
  as(admin, 'post', `/admin/payout-methods/${methodId}/${action}`).send(body);

export const revealNumber = (admin, methodId, body = { reason: 'test_reason paying out' }) =>
  as(admin, 'post', `/admin/payout-methods/${methodId}/account-number-accesses`).send(body);

// A submitted and verified method for `farmer`.
export const verifiedMethod = async (farmer, admin) => {
  const sent = await submitMethod(farmer);
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const verified = await decideMethod(admin, sent.body.payload.id, 'verify');
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
  return verified.body.payload;
};

export const currentSettlement = async (orderId) => {
  const [row] = await query(
    `SELECT id, version, net_payable::text AS net_payable, eligibility, hold_reason
       FROM settlements WHERE order_id = $1 AND is_current`,
    [orderId],
  );
  return row;
};

// A delivered and accepted order with its first statement.
export const settledOrder = async (world, listing, operator, partner, options) => {
  const order = await deliveredOrder(world, listing, operator, partner, options);
  const res = await acceptDelivery(world.buyer, order.id);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return { order, settlement: await currentSettlement(order.id) };
};

export const createPayout = (admin, body) => as(admin, 'post', '/admin/payouts').send(body);

export const payoutAction = (admin, payoutId, action, body = {}) =>
  as(admin, 'post', `/admin/payouts/${payoutId}/${action}`).send(body);

export const paidBody = (overrides = {}) => ({
  reference: `test_ref_${randomUUID().slice(0, 8)}`,
  paid_on: '2026-01-15',
  ...overrides,
});

export const orderSettlement = (user, orderId) => as(user, 'get', `/orders/${orderId}/settlement`);

export const payoutsOf = (orderId) =>
  query(
    `SELECT id, settlement_id, amount, status, channel, reference, paid_on, attempt_no,
            retry_of_id, reason, payout_method_id
       FROM payouts WHERE order_id = $1 ORDER BY created_at, id`,
    [orderId],
  );

export const minus = async (a, b) => {
  const [row] = await query('SELECT ($1::numeric - $2::numeric)::numeric(14,2)::text AS value', [
    a,
    b,
  ]);
  return row.value;
};

// The shared database keeps rows of earlier runs, so a list is searched page by page.
export const findInPages = async (user, path, matches) => {
  for (let page = 1; ; page += 1) {
    const joiner = path.includes('?') ? '&' : '?';
    const res = await as(user, 'get', `${path}${joiner}limit=100&page=${page}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const found = res.body.payload.items.find(matches);
    if (found || page >= res.body.payload.pagination.total_pages) {
      return found ?? null;
    }
  }
};
