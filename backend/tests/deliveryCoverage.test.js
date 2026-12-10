// FR-26a, FR-26b, FR-38a, FR-36h: service areas and delivery routes, maintained by staff.
// Coverage rows are deleted afterwards; audit entries are append-only and stay.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { api, closePool, createCleanup } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as, createUpazila, DHAKA, GAZIPUR } from './helpers/data.js';
import { auditOf, createRefusedCallers, fieldsIn } from './helpers/admin.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { freeDistrictPair } from './helpers/orders.js';

const cleanup = createCleanup();
let admin;
let logistics;
let upazila;
let otherUpazila;
let pair;
// A district with no district-wide row, for the whole-district case.
let bareDistrictId;

const createArea = async (body, actor = admin) => {
  const res = await as(actor, 'post', '/admin/service-areas').send(body);
  if (res.status === 201) {
    cleanup.track('service_areas', 'id', res.body.payload.id);
  }
  return res;
};

const createRoute = async (body, actor = admin) => {
  const res = await as(actor, 'post', '/admin/delivery-routes').send(body);
  if (res.status === 201) {
    cleanup.track('delivery_routes', 'id', res.body.payload.id);
  }
  return res;
};

before(async () => {
  await retireTestAccounts();
  admin = await createAdmin(['settings']);
  logistics = await createAccount({ role: 'logistics_operator', permissions: ['logistics'] });
  upazila = await createUpazila(cleanup, DHAKA);
  otherUpazila = await createUpazila(cleanup, GAZIPUR);
  pair = await freeDistrictPair();
  const [row] = await query(
    `SELECT d.id FROM districts d
      WHERE NOT EXISTS (SELECT 1 FROM service_areas sa
                         WHERE sa.district_id = d.id AND sa.upazila_id IS NULL)
      ORDER BY d.id DESC
      LIMIT 1`,
  );
  bareDistrictId = row.id;
});

after(async () => {
  try {
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-26a, FR-38a coverage: access', () => {
  it('needs a login', async () => {
    assert.equal((await api().get('/api/v1/admin/service-areas')).status, 401);
    assert.equal((await api().post('/api/v1/admin/delivery-routes').send({})).status, 401);
  });

  it('lets only administrators with settings change coverage', async () => {
    const body = { district_id: upazila.district_id, upazila_id: upazila.id };
    for (const user of await createRefusedCallers(cleanup, 'settings')) {
      assert.equal((await createArea(body, user)).status, 403);
      assert.equal(
        (await createRoute({ origin_district_id: DHAKA, destination_district_id: GAZIPUR }, user))
          .status,
        403,
      );
      assert.equal((await as(user, 'patch', '/admin/service-areas/1').send({ is_active: true })).status, 403);
      assert.equal((await as(user, 'patch', '/admin/delivery-routes/1').send({ is_active: true })).status, 403);
    }
    // Logistics staff read coverage to plan deliveries, but may not change it.
    assert.equal((await createArea(body, logistics)).status, 403);
  });

  it('lets logistics staff and settings administrators read, and nobody else', async () => {
    for (const user of [admin, logistics]) {
      assert.equal((await as(user, 'get', '/admin/service-areas')).status, 200);
      assert.equal((await as(user, 'get', '/admin/delivery-routes')).status, 200);
    }
    const refused = [
      await createAccount({ cleanup }),
      await createAdmin(['master_data'], { cleanup }),
      await createAccount({ cleanup, role: 'logistics_operator', permissions: ['payouts'] }),
    ];
    for (const user of refused) {
      assert.equal((await as(user, 'get', '/admin/service-areas')).status, 403);
      assert.equal((await as(user, 'get', '/admin/delivery-routes')).status, 403);
    }
  });
});

describe('FR-26a service areas', () => {
  it('validates the body', async () => {
    const empty = await createArea({});
    assert.equal(empty.status, 422);
    assert.deepEqual(fieldsIn(empty), ['district_id']);

    const flags = await createArea({ district_id: DHAKA, supports_pickup: 'yes', is_active: 1 });
    assert.deepEqual(fieldsIn(flags), ['is_active', 'supports_pickup']);

    const unknown = await createArea({ district_id: 32000 });
    assert.equal(unknown.status, 422);
    assert.deepEqual(fieldsIn(unknown), ['district_id']);

    const elsewhere = await createArea({ district_id: DHAKA, upazila_id: otherUpazila.id });
    assert.equal(elsewhere.status, 422);
    assert.deepEqual(fieldsIn(elsewhere), ['upazila_id']);
  });

  it('creates a whole-district area and an upazila area, with audit entries (FR-36h)', async () => {
    const district = await createArea({ district_id: bareDistrictId, supports_pickup: false });
    assert.equal(district.status, 201);
    assert.equal(district.body.payload.upazila_id, null);
    assert.equal(district.body.payload.supports_pickup, false);
    assert.equal(district.body.payload.supports_delivery, true);
    assert.equal(district.body.payload.is_active, true);

    const area = await createArea({ district_id: upazila.district_id, upazila_id: upazila.id });
    assert.equal(area.status, 201);
    assert.equal(area.body.payload.upazila_name_en, upazila.name_en);
    assert.deepEqual(await auditOf('service_area', area.body.payload.id), [
      {
        actor_id: admin.id,
        action: 'service_area.create',
        reason: null,
        old_values: null,
        new_values: {
          district_id: upazila.district_id,
          upazila_id: upazila.id,
          supports_pickup: true,
          supports_delivery: true,
          is_active: true,
        },
      },
    ]);

    const again = await createArea({ district_id: upazila.district_id, upazila_id: upazila.id });
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'SERVICE_AREA_EXISTS');
  });

  it('lets one of two parallel creates for the same place win', async () => {
    const place = await createUpazila(cleanup, GAZIPUR);
    const body = { district_id: place.district_id, upazila_id: place.id };
    const results = await Promise.all([createArea(body), createArea(body)]);
    assert.deepEqual(results.map((res) => res.status).sort(), [201, 409]);
  });

  it('changes the flags with an audit entry; the place itself is fixed', async () => {
    const place = await createUpazila(cleanup, DHAKA);
    const { id } = (await createArea({ district_id: place.district_id, upazila_id: place.id })).body
      .payload;

    assert.equal((await as(admin, 'patch', `/admin/service-areas/${id}`).send({})).status, 422);
    const ignored = await as(admin, 'patch', `/admin/service-areas/${id}`).send({
      district_id: GAZIPUR,
    });
    assert.equal(ignored.status, 422);

    const res = await as(admin, 'patch', `/admin/service-areas/${id}`).send({ is_active: false });
    assert.equal(res.status, 200);
    assert.equal(res.body.payload.is_active, false);
    assert.equal(res.body.payload.district_id, place.district_id);

    // The same value again changes nothing, so no second entry.
    await as(admin, 'patch', `/admin/service-areas/${id}`).send({ is_active: false });
    const updates = (await auditOf('service_area', id)).filter(
      (entry) => entry.action === 'service_area.update',
    );
    assert.deepEqual(updates, [
      {
        actor_id: admin.id,
        action: 'service_area.update',
        reason: null,
        old_values: { is_active: true },
        new_values: { is_active: false },
      },
    ]);

    const missing = await as(admin, 'patch', '/admin/service-areas/2147483647').send({
      is_active: true,
    });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.code, 'SERVICE_AREA_NOT_FOUND');
  });

  it('lists with filters and pagination', async () => {
    const place = await createUpazila(cleanup, GAZIPUR);
    await createArea({ district_id: place.district_id, upazila_id: place.id, is_active: false });

    const res = await as(logistics, 'get', `/admin/service-areas?district_id=${GAZIPUR}&is_active=false&limit=100`);
    assert.equal(res.status, 200);
    assert.ok(res.body.payload.items.some((item) => item.upazila_id === place.id));
    assert.ok(res.body.payload.items.every((item) => item.district_id === GAZIPUR && !item.is_active));
    assert.equal(res.body.payload.pagination.limit, 100);

    assert.equal((await as(admin, 'get', '/admin/service-areas?is_active=maybe')).status, 422);
    assert.equal((await as(admin, 'get', '/admin/service-areas?limit=101')).status, 422);
  });
});

describe('FR-26b delivery routes', () => {
  it('validates the body', async () => {
    const empty = await createRoute({});
    assert.equal(empty.status, 422);
    assert.deepEqual(fieldsIn(empty), ['destination_district_id', 'origin_district_id']);

    for (const fee of ['-1', '1.234', 12, 'abc']) {
      const res = await createRoute({
        origin_district_id: pair.origin,
        destination_district_id: pair.destination,
        base_fee: fee,
      });
      assert.deepEqual(fieldsIn(res), ['base_fee'], String(fee));
    }

    const unknown = await createRoute({ origin_district_id: 32000, destination_district_id: DHAKA });
    assert.equal(unknown.status, 422);
    assert.deepEqual(fieldsIn(unknown), ['origin_district_id']);
  });

  it('creates a route with an audit entry, refuses a duplicate, and changes the fee', async () => {
    const res = await createRoute({
      origin_district_id: pair.origin,
      destination_district_id: pair.destination,
      base_fee: '150.50',
    });
    assert.equal(res.status, 201);
    const route = res.body.payload;
    assert.equal(route.base_fee, '150.50');
    assert.equal(route.is_active, true);
    assert.deepEqual(await auditOf('delivery_route', route.id), [
      {
        actor_id: admin.id,
        action: 'delivery_route.create',
        reason: null,
        old_values: null,
        new_values: {
          origin_district_id: pair.origin,
          destination_district_id: pair.destination,
          is_active: true,
          base_fee: '150.50',
        },
      },
    ]);

    const again = await createRoute({
      origin_district_id: pair.origin,
      destination_district_id: pair.destination,
    });
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'DELIVERY_ROUTE_EXISTS');

    // The reverse direction is a separate route; the same district is allowed too.
    const reverse = await createRoute({
      origin_district_id: pair.destination,
      destination_district_id: pair.origin,
    });
    assert.equal(reverse.status, 201);
    assert.equal(reverse.body.payload.base_fee, null);
    const local = await createRoute({
      origin_district_id: pair.origin,
      destination_district_id: pair.origin,
    });
    assert.equal(local.status, 201);

    // null clears the fee.
    const cleared = await as(admin, 'patch', `/admin/delivery-routes/${route.id}`).send({
      base_fee: null,
      is_active: false,
    });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.payload.base_fee, null);
    assert.equal(cleared.body.payload.is_active, false);
    const update = (await auditOf('delivery_route', route.id)).at(-1);
    assert.equal(update.action, 'delivery_route.update');
    assert.deepEqual(update.old_values, { is_active: true, base_fee: '150.50' });
    assert.deepEqual(update.new_values, { is_active: false, base_fee: null });

    const list = await as(
      logistics,
      'get',
      `/admin/delivery-routes?origin_district_id=${pair.origin}&is_active=true`,
    );
    assert.equal(list.status, 200);
    assert.deepEqual(
      list.body.payload.items.map((item) => item.destination_district_id),
      [pair.origin],
    );

    const missing = await as(admin, 'patch', '/admin/delivery-routes/2147483647').send({
      is_active: true,
    });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.code, 'DELIVERY_ROUTE_NOT_FOUND');
  });
});
