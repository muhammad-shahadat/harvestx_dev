// Step 23. FR-35c, FR-36h, FR-38c, FR-38d: reconciliation items and the report exports.
//
// Orders, payments, refunds, payouts and audit entries stay on the database; the reconciliation
// items written here are removed, and accounts are retired. Money moves only through the fake
// gateway (API_PLAN decision 3).
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { auditOf, createRefusedCallers, fieldsIn } from './helpers/admin.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { setUpOrderParties } from './helpers/orders.js';
import { setListingStock } from './helpers/payments.js';
import { createRefund, paidOrder, refundBody } from './helpers/refunds.js';
import { createPartner } from './helpers/shipments.js';
import {
  createPayout,
  findInPages,
  paidBody,
  payoutAction,
  settledOrder,
  verifiedMethod,
} from './helpers/payouts.js';
import { imageStore } from './helpers/uploads.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { resetFakeGateway } from '../src/services/fakePaymentGateway.js';
import { csvCell, toCsv } from '../src/utils/csv.js';

const cleanup = createCleanup();
const keep = createCleanup();

const REPORTS = ['orders', 'payments', 'refunds', 'payouts', 'orders-by-district-crop'];

let world;
let listing;
let admin;
let secondAdmin;
let refused;
let order;
let payment;
let refund;
let payout;
let reference;
let today;
const itemIds = [];

const body = (overrides = {}) => ({
  record_type: 'payment',
  record_id: payment.id,
  provider_ref: 'test_provider_1',
  provider_amount: '1.50',
  discrepancy: 'test_discrepancy amounts differ',
  ...overrides,
});

const create = (user, fields) => as(user, 'post', '/admin/reconciliation-items').send(fields);

const opened = async (overrides) => {
  const res = await create(admin, body(overrides));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  itemIds.push(res.body.payload.id);
  return res.body.payload;
};

const resolve = (user, id, fields = { resolution_note: 'test_note provider statement matched' }) =>
  as(user, 'post', `/admin/reconciliation-items/${id}/resolve`).send(fields);

const report = (user, name, params) =>
  as(user, 'get', `/admin/reports-export/${name}?${new URLSearchParams(params)}`);

const daysFrom = async (date, days) => {
  const [row] = await query('SELECT ($1::date + $2::int)::text AS day', [date, days]);
  return row.day;
};

before(async () => {
  await retireTestAccounts();
  await resetRateLimits();
  resetFakeGateway();
  world = await setUpOrderParties({ cleanup, keep });
  listing = await world.liveListing({ available_quantity: '1000' });
  await setListingStock(listing.id, '1000');
  const operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  const refundsAdmin = await createAdmin(['refunds']);
  const payoutAdmin = await createAdmin(['payouts']);
  admin = await createAdmin(['reconciliation']);
  secondAdmin = await createAdmin(['reconciliation']);
  refused = await createRefusedCallers(cleanup, 'reconciliation');
  const partner = await createPartner(operator);

  ({ order, payment } = await paidOrder(world, listing, operator));
  const refunded = await createRefund(
    refundsAdmin,
    refundBody(payment.id, { reason: '=HYPERLINK("http://x","test_reason")' }),
  );
  assert.equal(refunded.status, 201, JSON.stringify(refunded.body));
  refund = refunded.body.payload;

  await verifiedMethod(world.farmer, payoutAdmin);
  const settled = await settledOrder(world, listing, operator, partner);
  const sent = await createPayout(payoutAdmin, {
    settlement_id: settled.settlement.id,
    amount: '10.00',
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  payout = sent.body.payload;
  const started = await payoutAction(payoutAdmin, payout.id, 'start-processing');
  assert.equal(started.status, 200, JSON.stringify(started.body));
  reference = `@test_ref_${randomUUID().slice(0, 8)}`;
  const paid = await payoutAction(payoutAdmin, payout.id, 'mark-paid', paidBody({ reference }));
  assert.equal(paid.status, 200, JSON.stringify(paid.body));

  [{ today }] = await query('SELECT dhaka_today()::text AS today');
});

beforeEach(async () => {
  await resetRateLimits();
  resetFakeGateway();
  imageStore.reset();
});

after(async () => {
  try {
    resetFakeGateway();
    await query('DELETE FROM reconciliation_items WHERE id = ANY($1::uuid[])', [itemIds]);
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-38c: reconciliation items', () => {
  it('needs an administrator with the reconciliation permission', async () => {
    assert.equal((await api().get('/api/v1/admin/reconciliation-items')).status, 401);
    for (const user of [...refused, world.buyer, world.farmer]) {
      assert.equal((await as(user, 'get', '/admin/reconciliation-items')).status, 403);
      assert.equal((await create(user, body())).status, 403);
      assert.equal((await resolve(user, randomUUID())).status, 403);
    }
  });

  it('validates a new item', async () => {
    const cases = [
      [{ record_type: 'order' }, 'record_type'],
      [{ record_id: 'x' }, 'record_id'],
      [{ provider_amount: 12.5 }, 'provider_amount'],
      [{ provider_amount: '-1' }, 'provider_amount'],
      [{ provider_amount: '1.005' }, 'provider_amount'],
      [{ discrepancy: '' }, 'discrepancy'],
      [{ provider_ref: 'x'.repeat(201) }, 'provider_ref'],
    ];
    for (const [overrides, field] of cases) {
      const res = await create(admin, body(overrides));
      assert.equal(res.status, 422, field);
      assert.deepEqual(fieldsIn(res), [field]);
    }
  });

  it('reads the system amount from the record and writes an audit entry', async () => {
    const records = [
      ['payment', payment],
      ['refund', refund],
      ['payout', payout],
    ];
    for (const [type, record] of records) {
      const item = await opened({
        record_type: type,
        record_id: record.id,
        system_amount: '999999.00',
      });
      assert.equal(item.system_amount, record.amount);
      assert.equal(item.provider_amount, '1.50');
      assert.equal(item.record.amount, record.amount);
      assert.equal(item.status, 'open');
      const [entry] = await auditOf('reconciliation_item', item.id);
      assert.equal(entry.action, 'reconciliation.create');
      assert.equal(entry.actor_id, admin.id);
    }
  });

  it('refuses a record that does not exist, or one of another type', async () => {
    for (const overrides of [{ record_id: randomUUID() }, { record_type: 'refund' }]) {
      const res = await create(admin, body(overrides));
      assert.equal(res.status, 404);
      assert.equal(res.body.code, 'RECORD_NOT_FOUND');
    }
  });

  it('lists them in pages with filters', async () => {
    const item = await opened();
    const found = await findInPages(
      admin,
      `/admin/reconciliation-items?status=open&record_type=payment`,
      (row) => row.id === item.id,
    );
    assert.equal(found.record.order_number, order.order_number);
    const filtered = await as(admin, 'get', `/admin/reconciliation-items?record_id=${refund.id}`);
    assert.ok(filtered.body.payload.items.every((row) => row.record_id === refund.id));
    assert.equal((await as(admin, 'get', '/admin/reconciliation-items?status=x')).status, 422);
  });

  it('needs a note to resolve', async () => {
    const item = await opened();
    for (const fields of [{}, { resolution_note: '   ' }, { resolution_note: 5 }]) {
      const res = await resolve(admin, item.id, fields);
      assert.equal(res.status, 422);
      assert.deepEqual(fieldsIn(res), ['resolution_note']);
    }
    const res = await resolve(admin, item.id);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.payload.status, 'resolved');
    assert.equal(res.body.payload.resolved_by, admin.id);
    assert.ok(res.body.payload.resolved_at.endsWith('Z'));
    assert.equal((await resolve(admin, randomUUID())).status, 404);
  });

  it('gives one result when the same item is resolved twice at once', async () => {
    const item = await opened();
    const answers = await Promise.all([
      resolve(admin, item.id, { resolution_note: 'test_note first' }),
      resolve(secondAdmin, item.id, { resolution_note: 'test_note second' }),
    ]);
    assert.deepEqual(answers.map((res) => res.status).sort(), [200, 409]);
    const winner = answers.find((res) => res.status === 200).body.payload;
    assert.equal(answers.find((res) => res.status === 409).body.code, 'ITEM_ALREADY_RESOLVED');
    const [row] = await query(
      'SELECT resolution_note, resolved_by FROM reconciliation_items WHERE id = $1',
      [item.id],
    );
    assert.equal(row.resolution_note, winner.resolution_note);
    assert.equal(row.resolved_by, winner.resolved_by);
    const entries = await auditOf('reconciliation_item', item.id);
    assert.equal(entries.filter((entry) => entry.action === 'reconciliation.resolve').length, 1);
  });
});

describe('FR-38d: report exports', () => {
  it('needs an administrator with the reconciliation permission', async () => {
    for (const name of REPORTS) {
      const params = { from: today, to: today };
      assert.equal(
        (await api().get(`/api/v1/admin/reports-export/${name}`)).status,
        401,
      );
      for (const user of [...refused, world.buyer]) {
        assert.equal((await report(user, name, params)).status, 403);
      }
    }
  });

  it('refuses a missing or bad date range with 422', async () => {
    const cases = [
      [{}, ['from', 'to']],
      [{ from: today }, ['to']],
      [{ to: today }, ['from']],
      [{ from: '2026-02-30', to: '2026-03-05' }, ['from']],
      [{ from: '01-01-2026', to: today }, ['from']],
      [{ from: '2026-01-01T00:00:00Z', to: today }, ['from']],
      [{ from: '2026-03-02', to: '2026-03-01' }, ['to']],
      [{ from: '2025-01-01', to: '2026-01-02' }, ['to']],
      [{ from: today, to: today, format: 'xlsx' }, ['format']],
    ];
    for (const name of REPORTS) {
      for (const [params, fields] of cases) {
        const res = await report(admin, name, params);
        assert.equal(res.status, 422, `${name} ${JSON.stringify(params)}`);
        assert.deepEqual(fieldsIn(res), fields);
      }
    }
    assert.equal((await report(admin, 'orders', { from: '2025-01-01', to: '2026-01-01' })).status, 200);
  });

  it('answers in JSON by default and in CSV on request', async () => {
    const params = { from: today, to: today };
    const expected = { orders: order.id, payments: payment.id, refunds: refund.id, payouts: payout.id };
    const keys = { orders: 'order_id', payments: 'payment_id', refunds: 'refund_id', payouts: 'payout_id' };
    for (const [name, id] of Object.entries(expected)) {
      const json = await report(admin, name, params);
      assert.equal(json.status, 200, JSON.stringify(json.body));
      const row = json.body.payload.items.find((item) => item[keys[name]] === id);
      assert.ok(row, name);

      const csv = await report(admin, name, { ...params, format: 'csv' });
      assert.equal(csv.status, 200);
      assert.match(csv.headers['content-type'], /^text\/csv; charset=utf-8/);
      assert.match(
        csv.headers['content-disposition'],
        new RegExp(`^attachment; filename="?${name}_${today}_${today}\.csv"?$`),
      );
      assert.equal(csv.headers['cache-control'], 'no-store');
      const header = csv.text.slice(1).split('\r\n')[0].split(',');
      assert.deepEqual([...header].sort(), Object.keys(row).sort());
      assert.ok(csv.text.includes(id));
    }
  });

  it('escapes cells a spreadsheet would run (FR-38d)', async () => {
    const params = { from: today, to: today, format: 'csv' };
    const refunds = (await report(admin, 'refunds', params)).text;
    assert.ok(refunds.includes(`"'=HYPERLINK(""http://x"",""test_reason"")"`));
    const payouts = (await report(admin, 'payouts', params)).text;
    assert.ok(payouts.includes(`"'${reference}"`));
    // JSON is not opened as a spreadsheet, so it keeps the stored text.
    const json = await report(admin, 'payouts', { from: today, to: today });
    assert.ok(json.body.payload.items.some((item) => item.reference === reference));
  });

  it('escapes every formula start and quotes what needs quoting', () => {
    // The added apostrophe itself starts the cell, so each of these is also quoted.
    for (const start of ['=', '+', '-', '@', '\t', '\r']) {
      assert.equal(csvCell(`${start}1`), `"'${start}1"`);
    }
    assert.equal(csvCell('a,b'), '"a,b"');
    assert.equal(csvCell('say "hi"'), '"say ""hi"""');
    assert.equal(csvCell('two\nlines'), '"two\nlines"');
    assert.equal(csvCell('12.50'), '12.50');
    assert.equal(csvCell(null), '');
    assert.equal(csvCell(false), 'false');
    assert.equal(toCsv(['a', 'b'], [{ a: 'ধান', b: null }]).slice(1), 'a,b\r\nধান,\r\n');
  });

  it('reads from and to as Dhaka days', async () => {
    // 18:30 UTC is already the next day in Dhaka.
    const day = '2001-03-10';
    const [original] = await query('SELECT initiated_at FROM payments WHERE id = $1', [payment.id]);
    try {
      await query(`UPDATE payments SET initiated_at = '2001-03-10T18:30:00Z' WHERE id = $1`, [
        payment.id,
      ]);
      const has = async (date) => {
        const res = await report(admin, 'payments', { from: date, to: date });
        return res.body.payload.items.some((item) => item.payment_id === payment.id);
      };
      assert.equal(await has(day), false);
      assert.equal(await has(await daysFrom(day, 1)), true);
    } finally {
      await query('UPDATE payments SET initiated_at = $2 WHERE id = $1', [
        payment.id,
        original.initiated_at,
      ]);
    }
  });

  it('totals orders by district and crop', async () => {
    const res = await report(admin, 'orders-by-district-crop', { from: today, to: today });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const row = res.body.payload.items.find(
      (item) => item.district_id === world.origin.district_id && item.crop_id === world.ids.crop_id,
    );
    assert.ok(row.order_count >= 2);
    assert.match(row.quantity_kg, /^\d+\.\d{3}$/);
    assert.match(row.product_value, /^\d+\.\d{2}$/);
    const csv = await report(admin, 'orders-by-district-crop', {
      from: today,
      to: today,
      format: 'csv',
    });
    assert.ok(csv.text.slice(1).startsWith('district_id,district_name_en'));
  });
});
