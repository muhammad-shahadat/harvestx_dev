import { closePool, createCleanup } from './helpers/index.js';
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { query } from './helpers/auth.js';
import { as, createUpazila } from './helpers/data.js';
import {
  applicationRows,
  attachmentRows,
  buyerFields,
  createApplicant,
  submit,
  submitFarmer,
} from './helpers/applications.js';
import { createAccount, createAdmin, REASON, retireTestAccounts } from './helpers/staff.js';
import { imageStore } from './helpers/uploads.js';
import { resetRateLimits } from '../src/middlewares/rateLimit.js';

const cleanup = createCleanup();
let upazila;
let admin;

before(async () => {
  await retireTestAccounts();
  upazila = await createUpazila(cleanup);
  admin = await createAdmin(['approvals']);
});

beforeEach(async () => {
  imageStore.reset();
  await resetRateLimits();
});

after(async () => {
  try {
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

const apply = async (user, kind = 'farmer') => {
  const res =
    kind === 'farmer'
      ? await submitFarmer(user, upazila)
      : await submit(user, 'buyer', buyerFields(upazila));
  assert.equal(res.status, 201);
  return res.body.payload.id;
};

const decide = (id, action, body = {}, actor = admin) =>
  as(actor, 'post', `/admin/applications/${id}/${action}`).send(body);

const withdraw = (userId, body = { reason: REASON }, actor = admin) =>
  as(actor, 'post', `/admin/users/${userId}/withdraw-verification`).send(body);

const roleOf = async (userId) =>
  (await query('SELECT role FROM users WHERE id = $1', [userId]))[0].role;

const farmerProfiles = (userId) =>
  query('SELECT district_id, upazila_id, application_id FROM farmer_profiles WHERE user_id = $1', [
    userId,
  ]);

const auditOf = (entityType, entityId) =>
  query(
    `SELECT actor_id, action, reason, old_values, new_values
       FROM audit_entries
      WHERE entity_type = $1 AND entity_id = $2
      ORDER BY id`,
    [entityType, entityId],
  );

const notificationsOf = (userId) =>
  query('SELECT type, params, entity_id FROM notifications WHERE user_id = $1 ORDER BY id', [
    userId,
  ]);

// The database is shared, so other rows may be ahead in the queue.
const findInQueue = async (filter, id) => {
  for (let page = 1; ; page += 1) {
    const res = await as(admin, 'get', `/admin/applications?${filter}&limit=100&page=${page}`);
    assert.equal(res.status, 200);
    const found = res.body.payload.items.find((item) => item.id === id);
    if (found || page >= res.body.payload.pagination.total_pages) {
      return found;
    }
  }
};

describe('FR-36a admin applications: access', () => {
  it('is for administrators with approvals only (FR-2b)', async () => {
    const applicant = await createApplicant(cleanup);
    const id = await apply(applicant);
    const refused = [
      applicant,
      await createAdmin(['user_management'], { cleanup }),
      await createAccount({ cleanup, role: 'logistics_operator', permissions: ['approvals'] }),
    ];

    for (const user of refused) {
      for (const res of [
        await as(user, 'get', '/admin/applications'),
        await as(user, 'get', `/admin/applications/${id}`),
        await as(user, 'get', `/admin/applications/${id}/documents/${randomUUID()}`),
        await decide(id, 'approve', {}, user),
        await decide(id, 'reject', { reason: REASON }, user),
        await decide(id, 'request-correction', { reason: REASON }, user),
        await withdraw(applicant.id, { reason: REASON }, user),
      ]) {
        assert.equal(res.status, 403);
      }
    }
    assert.equal((await applicationRows(applicant.id))[0].status, 'pending');
  });

  it('validates ids, filters and reasons, and answers 404 for unknown records', async () => {
    const id = randomUUID();

    for (const res of [
      await as(admin, 'get', '/admin/applications?status=unknown'),
      await as(admin, 'get', '/admin/applications?kind=admin'),
      await as(admin, 'get', '/admin/applications/not-a-uuid'),
      await as(admin, 'get', `/admin/applications/${id}/documents/not-a-uuid`),
      await decide(id, 'reject'),
      await decide(id, 'request-correction', { reason: '   ' }),
      await withdraw(id, {}),
    ]) {
      assert.equal(res.status, 422);
    }
    for (const res of [
      await as(admin, 'get', `/admin/applications/${id}`),
      await as(admin, 'get', `/admin/applications/${id}/documents/${randomUUID()}`),
      await decide(id, 'approve'),
      await decide(id, 'reject', { reason: REASON }),
      await withdraw(id),
    ]) {
      assert.equal(res.status, 404);
    }
  });
});

describe('FR-3b, FR-4b admin applications: review', () => {
  it('lists the queue and shows the detail with the mobile number (FR-1f)', async () => {
    const applicant = await createApplicant(cleanup, { mobileNumber: '01700000000' });
    const id = await apply(applicant);

    const queued = await findInQueue('status=pending&kind=farmer', id);
    assert.equal(queued.applicant_email, applicant.email);
    assert.equal(queued.details.farmer_card_last4, '7890');
    assert.equal(queued.mobile_number, undefined);
    assert.equal(await findInQueue('status=pending&kind=buyer', id), undefined);

    const res = await as(admin, 'get', `/admin/applications/${id}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.body.payload.mobile_number, '01700000000');
    assert.equal(res.body.payload.documents.length, 1);
    assert.equal(res.body.payload.documents[0].doc_type, 'farmer_card_front');
    assert.doesNotMatch(res.text, /storage_key|1234567890|_enc|password/);
  });

  it('FR-40d gives a short-lived signed URL, only through its own application', async () => {
    const applicant = await createApplicant(cleanup);
    const id = await apply(applicant);
    const [attachment] = await attachmentRows(applicant.id);
    const other = await createApplicant(cleanup);
    const otherId = await apply(other);

    const before = Date.now();
    const res = await as(admin, 'get', `/admin/applications/${id}/documents/${attachment.id}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.match(res.body.payload.url, /^https:\/\/signed\.test\//);
    // The URL was signed somewhere between these two instants, however slow the database was.
    const expiresAt = Date.parse(res.body.payload.expires_at);
    assert.ok(expiresAt - before > 4 * 60_000, String(expiresAt - before));
    assert.ok(expiresAt - Date.now() <= 5 * 60_000, String(expiresAt - Date.now()));
    assert.equal(imageStore.signed[0].storageKey, attachment.storage_key);
    assert.equal(imageStore.signed[0].format, 'png');

    const crossed = await as(
      admin,
      'get',
      `/admin/applications/${otherId}/documents/${attachment.id}`,
    );
    assert.equal(crossed.status, 404);
    assert.equal(imageStore.signed.length, 1);
  });
});

describe('FR-3b, FR-4b, FR-36h admin applications: decisions', () => {
  it('approves a farmer: role, profile, audit and notification', async () => {
    const applicant = await createApplicant(cleanup);
    const id = await apply(applicant);

    const res = await decide(id, 'approve');
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.status, 'approved');

    assert.equal(await roleOf(applicant.id), 'farmer');
    assert.deepEqual(await farmerProfiles(applicant.id), [
      { district_id: upazila.district_id, upazila_id: upazila.id, application_id: id },
    ]);
    assert.equal((await applicationRows(applicant.id))[0].decided_by, admin.id);
    assert.deepEqual(await auditOf('role_application', id), [
      {
        actor_id: admin.id,
        action: 'application.approve',
        reason: null,
        old_values: { status: 'pending', role: 'general_user' },
        new_values: { status: 'approved', role: 'farmer' },
      },
    ]);
    assert.deepEqual(await notificationsOf(applicant.id), [
      { type: 'application.approved', params: { kind: 'farmer' }, entity_id: id },
    ]);

    const me = await as(applicant, 'get', '/users/me');
    assert.equal(me.body.payload.latest_application.status, 'approved');
  });

  it('approves a buyer: role, business address and profile', async () => {
    const applicant = await createApplicant(cleanup);
    const id = await apply(applicant, 'buyer');

    assert.equal((await decide(id, 'approve')).status, 200);

    assert.equal(await roleOf(applicant.id), 'buyer');
    const rows = await query(
      `SELECT b.business_name, b.business_mobile, b.application_id, a.address_line, a.purpose,
              a.is_default
         FROM buyer_profiles b
         JOIN addresses a ON a.id = b.address_id AND a.user_id = b.user_id
        WHERE b.user_id = $1`,
      [applicant.id],
    );
    assert.deepEqual(rows, [
      {
        business_name: 'test_business',
        business_mobile: '01700000000',
        application_id: id,
        address_line: 'test_market road',
        purpose: 'delivery',
        is_default: true,
      },
    ]);
  });

  it('rejects and asks for corrections, and a resubmission links back (FR-3c, FR-3d)', async () => {
    const applicant = await createApplicant(cleanup);
    const first = await apply(applicant);

    const correction = await decide(first, 'request-correction', { reason: REASON });
    assert.equal(correction.status, 200);
    assert.equal(correction.body.payload.status, 'correction_requested');

    const second = await apply(applicant);
    const rejection = await decide(second, 'reject', { reason: REASON });
    assert.equal(rejection.body.payload.status, 'rejected');
    const third = await apply(applicant);

    assert.deepEqual(
      (await applicationRows(applicant.id)).map((row) => [row.id, row.supersedes_id]),
      [
        [first, null],
        [second, first],
        [third, second],
      ],
    );
    assert.equal(await roleOf(applicant.id), 'general_user');
    assert.equal((await farmerProfiles(applicant.id)).length, 0);

    const history = await as(applicant, 'get', '/applications/me');
    assert.equal(history.body.payload.items[1].decision_reason, REASON);
    assert.deepEqual(
      (await notificationsOf(applicant.id)).map((n) => [n.type, n.params.reason]),
      [
        ['application.correction_requested', REASON],
        ['application.rejected', REASON],
      ],
    );
    assert.equal((await auditOf('role_application', second))[0].action, 'application.reject');
  });

  it('decides once when approve and reject arrive together', async () => {
    const applicant = await createApplicant(cleanup);
    const id = await apply(applicant);

    const results = await Promise.all([
      decide(id, 'approve'),
      decide(id, 'reject', { reason: REASON }),
    ]);

    assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
    assert.equal(
      results.find((res) => res.status === 409).body.code,
      'APPLICATION_ALREADY_DECIDED',
    );
    assert.equal((await auditOf('role_application', id)).length, 1);
    assert.equal((await notificationsOf(applicant.id)).length, 1);
    const approved = (await applicationRows(applicant.id))[0].status === 'approved';
    assert.equal(await roleOf(applicant.id), approved ? 'farmer' : 'general_user');
  });

  it('does not approve a suspended applicant, but may still reject (FR-2e)', async () => {
    const applicant = await createApplicant(cleanup);
    const id = await apply(applicant);
    await query("UPDATE users SET account_status = 'suspended' WHERE id = $1", [applicant.id]);

    const res = await decide(id, 'approve');
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'APPLICANT_NOT_ELIGIBLE');
    assert.equal(await roleOf(applicant.id), 'general_user');

    assert.equal((await decide(id, 'reject', { reason: REASON })).status, 200);
  });
});

describe('FR-3h admin users: withdraw verification', () => {
  it('returns the farmer to general user and keeps the profile until a new approval', async () => {
    const applicant = await createApplicant(cleanup);
    const first = await apply(applicant);
    await decide(first, 'approve');

    const res = await withdraw(applicant.id);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.payload, { id: applicant.id, role: 'general_user' });
    assert.equal(await roleOf(applicant.id), 'general_user');
    assert.equal((await farmerProfiles(applicant.id))[0].application_id, first);
    assert.deepEqual(await auditOf('user', applicant.id), [
      {
        actor_id: admin.id,
        action: 'user.withdraw_verification',
        reason: REASON,
        old_values: { role: 'farmer' },
        new_values: { role: 'general_user' },
      },
    ]);
    assert.equal((await notificationsOf(applicant.id)).at(-1).type, 'verification.withdrawn');

    const again = await withdraw(applicant.id);
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'NOT_A_FARMER');

    const second = await apply(applicant);
    assert.equal((await decide(second, 'approve')).status, 200);
    assert.equal(await roleOf(applicant.id), 'farmer');
    assert.deepEqual(
      (await farmerProfiles(applicant.id)).map((p) => p.application_id),
      [second],
    );
  });
});
