import { api, closePool, createCleanup, testName, withTx } from './helpers/index.js';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { insertAuditEntry } from '../src/models/auditModel.js';

const cleanup = createCleanup();
const entityId = testName('entity');
let viewer;
let today;

// System entries have no actor, so no user is pinned by these append-only rows.
before(async () => {
  await retireTestAccounts();
  viewer = await createAdmin(['audit_view'], { cleanup });
  await withTx(async (client) => {
    for (const action of ['test_first', 'test_second']) {
      await insertAuditEntry(client, {
        actorType: 'system',
        action,
        entityType: 'user',
        entityId,
        newValues: { step: action },
        ip: '127.0.0.1',
      });
    }
  });
  [{ today }] = await query('SELECT dhaka_today()::text AS today');
});

after(async () => {
  try {
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

const list = (user, params) => as(user, 'get', `/admin/audit-entries?${params}`);

describe('FR-36h audit entries', () => {
  it('is for administrators with audit_view only', async () => {
    for (const user of [
      await createAccount({ cleanup }),
      await createAdmin(['user_management'], { cleanup }),
      await createAccount({ cleanup, role: 'logistics_operator', permissions: ['audit_view'] }),
    ]) {
      assert.equal((await list(user, '')).status, 403);
    }
    assert.equal((await api().get('/api/v1/admin/audit-entries')).status, 401);
  });

  it('filters by entity and action, newest first, paged', async () => {
    const res = await list(viewer, `entity_type=user&entity_id=${entityId}&limit=1`);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.payload.pagination, {
      page: 1,
      limit: 1,
      total: 2,
      total_pages: 2,
    });
    const [item] = res.body.payload.items;
    assert.equal(item.action, 'test_second');
    assert.equal(item.actor_type, 'system');
    assert.equal(item.actor_id, null);
    assert.equal(item.ip, '127.0.0.1');
    assert.deepEqual(item.new_values, { step: 'test_second' });

    const one = await list(viewer, `entity_id=${entityId}&action=test_first`);
    assert.equal(one.body.payload.pagination.total, 1);
  });

  it('filters by Dhaka date and actor', async () => {
    const total = async (params) =>
      (await list(viewer, `entity_id=${entityId}&${params}`)).body.payload.pagination.total;
    assert.equal(await total(`from=${today}&to=${today}`), 2);
    assert.equal(await total('to=2000-01-01'), 0);
    assert.equal(await total('from=2999-01-01'), 0);
    assert.equal(await total(`actor_id=${viewer.id}`), 0);
  });

  it('validates the filters', async () => {
    for (const params of [
      'actor_id=me',
      'entity_type=secret',
      'from=2026-13-01',
      'to=yesterday',
      'limit=500',
    ]) {
      assert.equal((await list(viewer, params)).status, 422, params);
    }
  });
});
