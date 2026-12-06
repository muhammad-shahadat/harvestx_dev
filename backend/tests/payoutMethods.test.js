// Step 20. FR-31a to FR-31c, FR-36h, FR-40a, FR-40c, FR-40g, FR-3h: payout details, their
// verification and the audited reveal of an account number.
//
// Orders and payout methods stay on the database; accounts are retired.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { orderBody, placeOrder, setUpOrderParties } from './helpers/orders.js';
import { setListingStock } from './helpers/payments.js';
import { noticesFor, paidOrder } from './helpers/refunds.js';
import { createFarmer } from './helpers/listings.js';
import {
  decideMethod,
  findInPages,
  methodBody,
  ownMethod,
  revealNumber,
  submitMethod,
} from './helpers/payouts.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';
import { resetFakeGateway } from '../src/services/fakePaymentGateway.js';

const cleanup = createCleanup();
const keep = createCleanup();

let world;
let listing;
let operator;
let payoutAdmin;
let otherAdmin;

const rowsOf = (farmerId) =>
  query(
    `SELECT id, status, account_last4, account_number_enc, routing_number, branch
       FROM payout_methods WHERE farmer_id = $1 ORDER BY created_at, id`,
    [farmerId],
  );

const auditsOf = (methodId) =>
  query(
    `SELECT actor_id, action, reason, old_values, new_values FROM audit_entries
      WHERE entity_type = 'payout_method' AND entity_id = $1 ORDER BY id`,
    [methodId],
  );

const submitted = async (farmer, body = methodBody()) => {
  const res = await submitMethod(farmer, body);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.payload;
};

const newFarmer = () => createFarmer(world.origin);

const asGeneralUser = async (userId, work) => {
  const [before] = await query('SELECT role FROM users WHERE id = $1', [userId]);
  await query(`UPDATE users SET role = 'general_user' WHERE id = $1`, [userId]);
  try {
    await work();
  } finally {
    await query('UPDATE users SET role = $2 WHERE id = $1', [userId, before.role]);
  }
};

before(async () => {
  await retireTestAccounts();
  world = await setUpOrderParties({ cleanup, keep });
  listing = await world.liveListing({ available_quantity: '1000' });
  operator = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  payoutAdmin = await createAdmin(['payouts']);
  otherAdmin = await createAdmin(['refunds']);
});

beforeEach(async () => {
  await resetRateLimits();
  resetFakeGateway();
  await setListingStock(listing.id, '1000');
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

describe('FR-31a submitting payout details', () => {
  it('needs a login and a farmer', async () => {
    const general = await createAccount();
    for (const user of [world.buyer, general, payoutAdmin]) {
      assert.equal((await submitMethod(user)).status, 403);
      assert.equal((await ownMethod(user)).status, 403);
    }
    assert.equal((await submitMethod({ token: 'nope' })).status, 401);
  });

  it('validates the body without echoing the number', async () => {
    const farmer = await newFarmer();
    const cases = [
      [{ kind: 'cash' }, 'kind'],
      [{ provider: '' }, 'provider'],
      [{ account_name: 'x'.repeat(101) }, 'account_name'],
      [{ account_number: '12ab5678' }, 'account_number'],
      [{ account_number: '1234567' }, 'account_number'],
      [{ account_number: 12345678901 }, 'account_number'],
      [{ kind: 'bank' }, 'routing_number'],
      [{ kind: 'bank', routing_number: '12' }, 'routing_number'],
      [{ routing_number: '123456789' }, 'routing_number'],
    ];
    for (const [overrides, field] of cases) {
      await resetRateLimits();
      const res = await submitMethod(farmer, methodBody(overrides));
      assert.equal(res.status, 422, JSON.stringify(overrides));
      assert.ok(res.body.errors.some((error) => error.field === field), field);
      assert.equal(JSON.stringify(res.body).includes('12ab5678'), false);
    }
    assert.deepEqual(await rowsOf(farmer.id), []);
  });

  it('stores the number encrypted and shows only its last four digits', async () => {
    const farmer = await newFarmer();
    assert.equal((await ownMethod(farmer)).body.code, 'PAYOUT_METHOD_NOT_FOUND');

    const number = '9876 5432-1098';
    const made = await submitted(
      farmer,
      methodBody({ kind: 'bank', account_number: number, routing_number: '123456789' }),
    );
    assert.equal(made.account_last4, '1098');
    assert.equal(made.status, 'pending_verification');
    const read = await ownMethod(farmer);
    assert.equal(read.status, 200);
    assert.equal(read.headers['cache-control'], 'no-store');
    assert.equal(read.body.payload.id, made.id);
    for (const body of [made, read.body]) {
      assert.equal(JSON.stringify(body).includes('987654321098'), false);
      assert.equal(JSON.stringify(body).includes('account_number'), false);
    }

    const [row] = await rowsOf(farmer.id);
    assert.equal(row.account_number_enc.includes(Buffer.from('987654321098')), false);
    assert.equal(JSON.stringify(await auditsOf(made.id)).includes('987654321098'), false);
  });

  it('keeps the replaced row as superseded and asks for verification again', async () => {
    const farmer = await newFarmer();
    const first = await submitted(farmer);
    assert.equal((await decideMethod(payoutAdmin, first.id, 'verify')).status, 200);
    const second = await submitted(farmer);
    assert.equal(second.status, 'pending_verification');
    assert.deepEqual(
      (await rowsOf(farmer.id)).map((row) => row.status),
      ['superseded', 'pending_verification'],
    );
    const [audit] = await auditsOf(second.id);
    assert.deepEqual(audit.old_values, { superseded_id: first.id });
  });

  it('two submissions at once leave one current row', async () => {
    const farmer = await newFarmer();
    const results = await Promise.all([submitMethod(farmer), submitMethod(farmer)]);
    assert.deepEqual(
      results.map((res) => res.status),
      [201, 201],
    );
    assert.deepEqual(
      (await rowsOf(farmer.id)).map((row) => row.status).sort(),
      ['pending_verification', 'superseded'],
    );
  });

  it('shows another farmer nothing of mine', async () => {
    const farmer = await newFarmer();
    await submitted(farmer);
    const other = await ownMethod(await newFarmer());
    assert.equal(other.status, 404);
    assert.equal(other.body.code, 'PAYOUT_METHOD_NOT_FOUND');
  });
});

describe('FR-3h, FR-31a a withdrawn farmer', () => {
  it('may manage payout details only while an order or statement awaits payment', async () => {
    const idle = await newFarmer();
    await asGeneralUser(idle.id, async () => {
      assert.equal((await ownMethod(idle)).status, 403);
      assert.equal((await submitMethod(idle)).status, 403);
    });

    const asked = await newFarmer();
    const own = await world.liveListing({}, asked);
    await placeOrder(world.buyer, orderBody(own.id, world.buyerAddressId));
    await asGeneralUser(asked.id, async () => {
      // A requested order is not in progress.
      assert.equal((await submitMethod(asked)).status, 403);
    });

    await paidOrder(world, listing, operator);
    await asGeneralUser(world.farmer.id, async () => {
      const res = await submitMethod(world.farmer);
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.equal((await ownMethod(world.farmer)).status, 200);
    });
  });
});

describe('FR-31b verifying payout details', () => {
  it('is for administrators with payouts', async () => {
    const made = await submitted(await newFarmer());
    for (const user of [world.farmer, world.buyer, otherAdmin, operator]) {
      assert.equal((await as(user, 'get', '/admin/payout-methods')).status, 403);
      assert.equal((await decideMethod(user, made.id, 'verify')).status, 403);
      assert.equal((await decideMethod(user, made.id, 'reject')).status, 403);
    }
    assert.equal((await as(payoutAdmin, 'get', '/admin/payout-methods?status=x')).status, 422);
    assert.equal((await decideMethod(payoutAdmin, 'nope', 'verify')).status, 422);
    assert.equal((await decideMethod(payoutAdmin, made.id, 'reject', {})).status, 422);
    assert.equal((await decideMethod(payoutAdmin, randomUUID(), 'verify')).status, 404);
  });

  it('lists the queue, decides once, audits and tells the farmer', async () => {
    const farmer = await newFarmer();
    const made = await submitted(farmer);
    const queued = await findInPages(payoutAdmin, '/admin/payout-methods', (m) => m.id === made.id);
    assert.equal(queued.farmer_id, farmer.id);
    assert.equal(queued.farmer_name, 'test_user');
    assert.equal(queued.account_number_enc, undefined);

    const results = await Promise.all([
      decideMethod(payoutAdmin, made.id, 'verify', {}),
      decideMethod(payoutAdmin, made.id, 'verify', {}),
    ]);
    assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
    assert.equal((await decideMethod(payoutAdmin, made.id, 'reject')).status, 409);
    assert.equal((await ownMethod(farmer)).body.payload.status, 'verified');
    assert.equal(
      (await auditsOf(made.id)).filter((row) => row.action === 'payout_method.verify').length,
      1,
    );
    assert.equal(
      (await noticesFor(farmer.id, 'payout_method.verified', 'payout_method', made.id)).length,
      1,
    );

    const second = await submitted(farmer);
    const rejected = await decideMethod(payoutAdmin, second.id, 'reject', {
      reason: 'test_reason name differs',
    });
    assert.equal(rejected.body.payload.status, 'rejected');
    const [notice] = await noticesFor(
      farmer.id,
      'payout_method.rejected',
      'payout_method',
      second.id,
    );
    assert.equal(notice.params.reason, 'test_reason name differs');
  });
});

describe('FR-31c, FR-36h revealing an account number', () => {
  it('is refused without payouts, without a reason and for superseded rows', async () => {
    const farmer = await newFarmer();
    const first = await submitted(farmer);
    for (const user of [farmer, world.buyer, otherAdmin, operator]) {
      const res = await revealNumber(user, first.id);
      assert.equal(res.status, 403);
      assert.equal(res.headers['cache-control'], 'no-store');
    }
    for (const body of [{}, { reason: '   ' }, { reason: 'x'.repeat(501) }]) {
      assert.equal((await revealNumber(payoutAdmin, first.id, body)).status, 422);
    }
    assert.equal((await revealNumber(payoutAdmin, randomUUID())).status, 404);

    await submitted(farmer);
    const old = await revealNumber(payoutAdmin, first.id);
    assert.equal(old.status, 409);
    assert.equal(old.body.code, 'PAYOUT_METHOD_SUPERSEDED');
    assert.equal(
      (await auditsOf(first.id)).some((row) => row.action.endsWith('account_number_access')),
      false,
    );
  });

  it('returns the number once audited, uncached, and keeps it out of the audit entry', async () => {
    const farmer = await newFarmer();
    const body = methodBody();
    const made = await submitted(farmer, body);
    const res = await revealNumber(payoutAdmin, made.id);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.body.payload.account_number, body.account_number);
    assert.equal(res.body.payload.account_number_enc, undefined);

    const entries = (await auditsOf(made.id)).filter(
      (row) => row.action === 'payout_method.account_number_access',
    );
    assert.equal(entries.length, 1);
    assert.equal(entries[0].actor_id, payoutAdmin.id);
    assert.equal(entries[0].reason, 'test_reason paying out');
    assert.equal(JSON.stringify(entries).includes(body.account_number), false);
  });

  it('is rate limited per account', async () => {
    const made = await submitted(await newFarmer());
    const statuses = [];
    for (let i = 0; i < 31; i += 1) {
      statuses.push((await revealNumber(payoutAdmin, made.id)).status);
    }
    assert.equal(statuses.at(-1), 429);
    assert.equal(statuses.filter((status) => status === 201).length, 30);
  });
});
