// FR-34, FR-36h, FR-42e. Corrected entries and their history cannot be deleted: they stay, expired,
// in one test market, and the administrators who wrote them are retired.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, closePool, createCleanup, testName } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as, DHAKA } from './helpers/data.js';
import { createAdmin, REASON, retireTestAccounts } from './helpers/staff.js';
import { auditOf, createRefusedCallers, fieldsIn } from './helpers/admin.js';
import { seedIds } from './helpers/listings.js';
import {
  createMarket,
  historyMarket,
  priceDays,
  removePriceEntries,
  retireHistoryMarket,
} from './helpers/prices.js';

const cleanup = createCleanup();
let ids;
let days;
let admin;
let secondAdmin;
let market;
let history;

const entryBody = (overrides = {}) => ({
  price_type: 'retail',
  crop_id: ids.crop_id,
  market_id: history,
  price: '80.00',
  unit_id: ids.unit_id,
  observed_on: days.today,
  source: testName('source'),
  ...overrides,
});

const add = async (overrides) => {
  const res = await as(admin, 'post', '/admin/price-entries').send(entryBody(overrides));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.payload;
};

const correct = (id, body, user = admin) =>
  as(user, 'patch', `/admin/price-entries/${id}`).send({ reason: REASON, ...body });

const expire = (id, user = admin) => as(user, 'post', `/admin/price-entries/${id}/expire`);

const revisions = async (id) => {
  const res = await as(admin, 'get', `/admin/price-entries/${id}/revisions`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.payload.items;
};

before(async () => {
  await retireTestAccounts();
  ids = await seedIds();
  days = await priceDays();
  admin = await createAdmin(['price_entries']);
  secondAdmin = await createAdmin(['price_entries']);
  market = await createMarket(cleanup, DHAKA);
  history = await historyMarket();
});

after(async () => {
  try {
    await removePriceEntries([market, history]);
    await retireHistoryMarket(history);
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

const endpoints = (id) => [
  ['get', '/admin/price-entries'],
  ['post', '/admin/price-entries', entryBody()],
  ['get', `/admin/price-entries/${id}/revisions`],
  ['patch', `/admin/price-entries/${id}`, { price: '1.00', reason: REASON }],
  ['post', `/admin/price-entries/${id}/expire`],
];

describe('FR-34 who may manage prices', () => {
  it('needs an administrator with the price_entries permission', async () => {
    const entry = await add({ market_id: market });
    const callers = await createRefusedCallers(cleanup, 'price_entries');

    for (const [method, path, body] of endpoints(entry.id)) {
      assert.equal((await api()[method](`/api/v1${path}`)).status, 401, `${method} ${path}`);
      for (const user of callers) {
        const res = await as(user, method, path).send(body);

        assert.equal(res.status, 403, `${method} ${path}`);
      }
    }
    const [row] = await query('SELECT price, is_expired FROM price_entries WHERE id = $1', [
      entry.id,
    ]);
    assert.deepEqual(row, { price: '80.00', is_expired: false });
  });

  it('answers 404 for an entry that does not exist', async () => {
    for (const [method, path, body] of endpoints(randomUUID()).slice(2)) {
      const res = await as(admin, method, path).send(body);

      assert.equal(res.status, 404, `${method} ${path}`);
    }
  });
});

describe('FR-34 validation', () => {
  it('checks every field of a new entry', async () => {
    const empty = await as(admin, 'post', '/admin/price-entries').send({});
    const bad = await as(admin, 'post', '/admin/price-entries').send(
      entryBody({ price_type: 'wholesale', price: 80, observed_on: '2026-02-30', source: ' ' }),
    );

    assert.equal(empty.status, 422);
    assert.deepEqual(fieldsIn(empty), [
      'crop_id',
      'market_id',
      'observed_on',
      'price',
      'price_type',
      'source',
      'unit_id',
    ]);
    assert.deepEqual(fieldsIn(bad), ['observed_on', 'price', 'price_type', 'source']);
  });

  it('refuses unknown references, a future date and a price the unit cannot hold', async () => {
    for (const [overrides, field] of [
      [{ crop_id: 2147483647 }, 'crop_id'],
      [{ market_id: 2147483647 }, 'market_id'],
      [{ unit_id: 2147483647 }, 'unit_id'],
      [{ observed_on: days.tomorrow }, 'observed_on'],
      // Too large to hold per kg: price_per_kg is a narrower column than price.
      [{ price: '999999999999.99' }, 'price'],
    ]) {
      const res = await as(admin, 'post', '/admin/price-entries').send(
        entryBody({ market_id: market, ...overrides }),
      );

      assert.equal(res.status, 422, `${field} ${JSON.stringify(res.body)}`);
      assert.deepEqual(fieldsIn(res), [field]);
    }
  });

  it('checks a correction, its reason and the list filters', async () => {
    const entry = await add({ market_id: market });

    const noReason = await as(admin, 'patch', `/admin/price-entries/${entry.id}`).send({
      price: '90',
    });
    const nothing = await correct(entry.id, {});
    const future = await correct(entry.id, { observed_on: days.tomorrow });
    const filters = await as(admin, 'get', '/admin/price-entries?price_type=x&crop_id=0&limit=101');

    assert.deepEqual(fieldsIn(noReason), ['reason']);
    assert.equal(nothing.status, 422);
    assert.deepEqual(fieldsIn(future), ['observed_on']);
    assert.deepEqual(fieldsIn(filters), ['crop_id', 'limit', 'price_type']);
  });
});

describe('FR-34a adding and listing', () => {
  it('stores the entry with its price per kg and audit entry', async () => {
    const entry = await add({
      market_id: market,
      price_type: 'farm_gate',
      price: '1500',
      unit_id: ids.other_unit_id,
    });
    const [unit] = await query('SELECT round(1500 / kg_equivalent, 4) AS per_kg FROM units WHERE id = $1', [
      ids.other_unit_id,
    ]);

    assert.equal(entry.price, '1500.00');
    assert.equal(entry.price_per_kg, unit.per_kg);
    assert.equal(entry.is_current, true);
    assert.equal(entry.created_by, admin.id);
    const [audit] = await auditOf('price_entry', entry.id);
    assert.equal(audit.action, 'price_entry.create');
    assert.equal(audit.actor_id, admin.id);
    assert.equal(audit.new_values.price, '1500.00');
  });

  it('says which entries are current and filters them (FR-34d)', async () => {
    const own = await createMarket(cleanup, DHAKA);
    const fresh = await add({ market_id: own });
    const stale = await add({ market_id: own, observed_on: days.stale });
    const farmGate = await add({ market_id: own, price_type: 'farm_gate' });
    try {
      const all = await as(admin, 'get', `/admin/price-entries?market_id=${own}`);
      const retail = await as(
        admin,
        'get',
        `/admin/price-entries?market_id=${own}&price_type=retail&crop_id=${ids.crop_id}`,
      );

      const current = Object.fromEntries(
        all.body.payload.items.map((item) => [item.id, item.is_current]),
      );
      assert.deepEqual(current, { [fresh.id]: true, [stale.id]: false, [farmGate.id]: true });
      assert.equal(all.body.payload.pagination.total, 3);
      assert.equal(retail.body.payload.pagination.total, 2);
    } finally {
      await removePriceEntries([own]);
    }
  });
});

describe('FR-34b correcting', () => {
  it('keeps the earlier values in history and the audit', async () => {
    const entry = await add();

    const res = await correct(entry.id, { price: '95.50' });

    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.payload.price, '95.50');
    assert.equal(res.body.payload.price_per_kg, '95.5000');
    const [revision] = await revisions(entry.id);
    assert.deepEqual(revision.old_values, { price: '80.00' });
    assert.deepEqual(revision.new_values, { price: '95.50' });
    assert.equal(revision.changed_by, admin.id);
    assert.equal(revision.reason, REASON);
    const [, audit] = await auditOf('price_entry', entry.id);
    assert.equal(audit.action, 'price_entry.update');
    assert.equal(audit.reason, REASON);

    assert.equal((await correct(entry.id, { price: '95.5' })).status, 200);
    assert.equal((await revisions(entry.id)).length, 1, 'the same value is not a correction');
  });

  it('chains the history when two corrections arrive together', async () => {
    const entry = await add();

    const results = await Promise.all([
      correct(entry.id, { price: '81.00' }, admin),
      correct(entry.id, { price: '82.00' }, secondAdmin),
    ]);

    assert.deepEqual(results.map((res) => res.status), [200, 200]);
    const [second, first] = await revisions(entry.id);
    assert.equal(first.old_values.price, '80.00');
    assert.equal(second.old_values.price, first.new_values.price);
  });
});

describe('FR-34c expiring', () => {
  it('expires an entry once, even when asked twice at the same moment', async () => {
    const entry = await add({ market_id: market });

    const results = await Promise.all([expire(entry.id, admin), expire(entry.id, secondAdmin)]);

    assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
    const done = results.find((res) => res.status === 200).body.payload;
    assert.equal(done.is_expired, true);
    assert.equal(done.expired_reason, 'manual');
    assert.equal(done.is_current, false);
    const audits = await auditOf('price_entry', entry.id);
    assert.deepEqual(audits.map((row) => row.action), ['price_entry.create', 'price_entry.expire']);
  });

  it('stays expired when corrected', async () => {
    const entry = await add();
    await expire(entry.id);

    const res = await correct(entry.id, { price: '81.00' });

    assert.equal(res.body.payload.is_expired, true);
    assert.equal(res.body.payload.is_current, false);
  });
});
