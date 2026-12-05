// Step 16. FR-24e, FR-39b, FR-40g, decision 7: invoices and receipts of a paid order, listed and
// downloaded as printable HTML. Every value is escaped.
//
// No real provider is called (setupEnv.js). Orders, payments and invoices stay on the database.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { setUpOrderParties } from './helpers/orders.js';
import { resetAggregation } from './helpers/aggregation.js';
import { finishAtGateway, readyOrder, startPaid, verify } from './helpers/payments.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { resetFakeGateway } from '../src/services/fakePaymentGateway.js';

const cleanup = createCleanup();
const keep = createCleanup();

let world;
let listing;
let operator;
let reconciler;
let refundsAdmin;
let paid;
let payment;

const listInvoices = (user, orderId) => as(user, 'get', `/orders/${orderId}/invoices`);
const download = (user, invoiceId) => as(user, 'get', `/invoices/${invoiceId}/download`);

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  listing = await world.liveListing({ available_quantity: '5000' });
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  reconciler = await createAdmin(['reconciliation']);
  refundsAdmin = await createAdmin(['refunds']);
  await resetAggregation(world.origin.district_id, world.ids.crop_id);
  resetFakeGateway();

  // A name with markup, copied onto the documents when the payment is applied.
  await query(`UPDATE users SET full_name = $2 WHERE id = $1`, [
    world.buyer.id,
    'test_<script>alert(1)</script> & "Co"',
  ]);
  paid = await readyOrder(world, listing, operator, { quantity: '1234.5' });
  payment = await startPaid(world, paid.id);
  await finishAtGateway(payment, 'succeeded');
  const res = await verify(world.buyer, payment.id);
  assert.equal(res.body.payload.outcome, 'applied');
});

beforeEach(async () => {
  await resetRateLimits();
});

after(async () => {
  try {
    resetFakeGateway();
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-24e GET /orders/:id/invoices', () => {
  it('lists the invoice and the receipt to the buyer, with amounts as text', async () => {
    const res = await listInvoices(world.buyer, paid.id);
    assert.equal(res.status, 200);
    const { items, pagination } = res.body.payload;
    assert.equal(pagination.total, 2);
    assert.deepEqual(
      items.map((item) => [item.kind, item.document_number]).sort(),
      [
        ['invoice', `INV-${paid.order_number}-1`],
        ['receipt', `RCT-${paid.order_number}-1`],
      ],
    );
    for (const item of items) {
      assert.equal(item.payment_id, payment.id);
      assert.equal(item.amounts.currency, 'BDT');
      assert.equal(item.amounts.amount_paid, payment.amount);
      assert.equal(item.amounts.total_payable, payment.amount);
      assert.equal(item.amounts.quantity, '1234.500');
      for (const key of ['subtotal', 'delivery_charge', 'platform_charge', 'discount']) {
        assert.equal(typeof item.amounts[key], 'string', key);
      }
      assert.match(item.issued_at, /Z$/);
    }
  });

  it('shows an unpaid order no documents', async () => {
    const unpaid = await readyOrder(world, listing, operator);
    const res = await listInvoices(world.buyer, unpaid.id);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.payload.items, []);
  });

  it("hides them from everyone but the buyer and reconciliation staff (FR-40g)", async () => {
    for (const user of [world.farmer, world.otherBuyer, refundsAdmin, operator]) {
      const res = await listInvoices(user, paid.id);
      assert.equal(res.status, 404);
      assert.equal(res.body.code, 'ORDER_NOT_FOUND');
    }
    const staff = await listInvoices(reconciler, paid.id);
    assert.equal(staff.status, 200);
    assert.equal(staff.body.payload.items.length, 2);
    assert.equal((await listInvoices(reconciler, randomUUID())).status, 404);
    assert.equal((await listInvoices(world.buyer, 'x')).status, 422);
  });
});

describe('FR-24e, decision 7 GET /invoices/:id/download', () => {
  it('sends printable, escaped HTML as a file', async () => {
    const [invoice] = (await listInvoices(world.buyer, paid.id)).body.payload.items.filter(
      (item) => item.kind === 'invoice',
    );
    const res = await download(world.buyer, invoice.id);
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /^text\/html; charset=utf-8/);
    assert.equal(
      res.headers['content-disposition'],
      `attachment; filename="INV-${paid.order_number}-1.html"`,
    );
    assert.equal(res.headers['cache-control'], 'no-store');
    const html = res.text;
    assert.ok(html.startsWith('<!DOCTYPE html>'));
    assert.ok(html.includes(`INV-${paid.order_number}-1`));
    assert.ok(html.includes('test_&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Co&quot;'));
    assert.equal(html.includes('<script>'), false);
    // FR-39b: BDT, digits grouped on the text itself.
    const total = payment.amount.replace(/\B(?=(\d{3})+(?!\d))/, ',');
    assert.ok(html.includes(`BDT ${total}`), total);
    assert.ok(html.includes('1234.500'));
  });

  it("is the buyer's and reconciliation staff's only", async () => {
    const [invoice] = (await listInvoices(world.buyer, paid.id)).body.payload.items;
    for (const user of [world.farmer, world.otherBuyer, refundsAdmin, operator]) {
      const res = await download(user, invoice.id);
      assert.equal(res.status, 404);
      assert.equal(res.body.code, 'INVOICE_NOT_FOUND');
    }
    const staff = await download(reconciler, invoice.id);
    assert.equal(staff.status, 200);
    assert.match(staff.headers['content-type'], /^text\/html/);
    assert.equal((await download(world.buyer, randomUUID())).status, 404);
    assert.equal((await download(world.buyer, 'nope')).status, 422);
  });
});
