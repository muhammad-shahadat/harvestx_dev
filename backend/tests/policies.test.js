import { api, closePool, createCleanup } from './helpers/index.js';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { query } from './helpers/auth.js';
import { as } from './helpers/data.js';
import { auditOf, createRefusedCallers, fieldsIn } from './helpers/admin.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';

// Policies published here are current until the cleanup deletes them; they carry a prefix.
const KIND = 'adjustment';
const TEXT = { body_bn: 'test_নীতি\nদ্বিতীয় লাইন', body_en: 'test_policy\nsecond line' };

const cleanup = createCleanup();
let admin;
let reader;

const publish = async (body = { kind: KIND, ...TEXT }, actor = admin) => {
  const res = await as(actor, 'post', '/admin/policies').send(body);
  if (res.status === 201) {
    cleanup.track('policy_documents', 'id', res.body.payload.id);
  }
  return res;
};

const latestVersion = async () =>
  (
    await query(
      'SELECT coalesce(max(version), 0)::int AS version FROM policy_documents WHERE kind = $1',
      [KIND],
    )
  )[0].version;

before(async () => {
  await retireTestAccounts();
  admin = await createAdmin(['settings']);
  reader = await createAccount({ cleanup });
});

after(async () => {
  try {
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-38a policies: access', () => {
  it('lets administrators with settings publish, and any logged-in user read', async () => {
    const before = await latestVersion();
    for (const user of await createRefusedCallers(cleanup, 'settings')) {
      assert.equal((await publish(undefined, user)).status, 403);
    }
    assert.equal(await latestVersion(), before);

    assert.equal((await api().get('/api/v1/policies')).status, 401);
    assert.equal((await api().post('/api/v1/admin/policies').send({})).status, 401);
    assert.equal((await as(reader, 'get', '/policies')).status, 200);
  });
});

describe('FR-22a, FR-38a policies: publishing', () => {
  it('validates the kind and both texts; line breaks are kept', async () => {
    const res = await publish({ kind: 'refund', body_bn: '', body_en: 'bad\u0007text' });
    assert.equal(res.status, 422);
    assert.deepEqual(fieldsIn(res), ['body_bn', 'body_en', 'kind']);

    const long = await publish({ kind: KIND, body_bn: 'x'.repeat(20_001), body_en: 'x' });
    assert.deepEqual(fieldsIn(long), ['body_bn']);
  });

  it('publishes a new version that becomes current, with an audit entry (FR-36h)', async () => {
    const before = await latestVersion();
    const res = await publish();
    assert.equal(res.status, 201);
    const policy = res.body.payload;
    assert.equal(policy.version, before + 1);
    assert.equal(policy.body_en, TEXT.body_en);

    const list = await as(reader, 'get', '/policies');
    const currentOfKind = list.body.payload.items.find((item) => item.kind === KIND);
    assert.deepEqual(currentOfKind, policy);
    assert.ok(list.body.payload.items.every((item) => ['cancellation', 'adjustment', 'settlement'].includes(item.kind)));

    const one = await as(reader, 'get', `/policies/${KIND}/${policy.version}`);
    assert.equal(one.status, 200);
    assert.deepEqual(one.body.payload, policy);

    assert.deepEqual(await auditOf('policy_document', policy.id), [
      {
        actor_id: admin.id,
        action: 'policy.publish',
        reason: null,
        old_values: null,
        new_values: { kind: KIND, version: policy.version },
      },
    ]);
  });

  it('gives two versions published at once consecutive numbers', async () => {
    const before = await latestVersion();
    const results = await Promise.all([publish(), publish()]);
    assert.deepEqual(
      results.map((res) => res.status),
      [201, 201],
    );
    assert.deepEqual(
      results.map((res) => res.body.payload.version).sort((a, b) => a - b),
      [before + 1, before + 2],
    );
  });

  it('answers 404 for an unknown version and 422 for a bad kind or version', async () => {
    const missing = await as(reader, 'get', `/policies/${KIND}/2147483647`);
    assert.equal(missing.status, 404);
    assert.equal(missing.body.code, 'POLICY_NOT_FOUND');
    assert.equal((await as(reader, 'get', '/policies/refund/1')).status, 422);
    assert.equal((await as(reader, 'get', `/policies/${KIND}/0`)).status, 422);
  });
});
