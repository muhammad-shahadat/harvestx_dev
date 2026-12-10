// FR-34f, FR-42: the price gap and savings view. Every figure is built on this file's own crop, so
// other rows in the shared database cannot change it. Business settings are append-only, so the
// expected earnings are worked out from the settings now in force instead of changing them.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { api, closePool, createCleanup, testName } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { as, createUpazila, DHAKA, GAZIPUR } from './helpers/data.js';
import { createAccount, createAdmin, retireTestAccounts } from './helpers/staff.js';
import { fieldsIn } from './helpers/admin.js';
import {
  createFarmer,
  createListing,
  listingBody,
  makeLive,
  removeListings,
  seedIds,
} from './helpers/listings.js';
import { createMarket, priceDays, removePriceEntries } from './helpers/prices.js';

const NO_DATA = 'No recent data';

const cleanup = createCleanup();
const farmers = [];
const markets = [];
let ids;
let days;
let upazila;
let farmer;
let viewer;
let author;
let dhakaMarket;
let localMarket;
let minListings;
// One crop per situation.
let full;
let empty;
let staleCrop;
let fewListings;

const createCrop = async () => {
  const [crop] = await query(
    `INSERT INTO crops (name_bn, name_en) VALUES ('test_ফসল', $1) RETURNING id, name_bn, name_en`,
    [testName('crop')],
  );
  cleanup.track('crops', 'id', crop.id);
  return crop;
};

const addPrice = (crop, type, marketId, price, observedOn, unitId = ids.unit_id) =>
  query(
    `INSERT INTO price_entries (price_type, crop_id, market_id, price, unit_id, observed_on, source,
                                created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [type, crop.id, marketId, price, unitId, observedOn, `test_source_${type}_${price}`, author.id],
  );

const addListing = async (crop, askingPrice, overrides = {}) => {
  const body = listingBody(ids, upazila, { crop_id: crop.id, ...overrides });
  if (askingPrice !== null) {
    body.asking_price = askingPrice;
  }
  const listing = await createListing(farmer, body);
  await makeLive(listing.id);
  return listing;
};

const gapOf = async (crop, queryText = '', user = viewer) => {
  const res = await as(user, 'get', `/crops/${crop.id}/price-gap${queryText}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.payload;
};

const assertNoData = (figure) => {
  assert.equal(figure.price_per_kg, null);
  assert.equal(figure.source, null);
  assert.equal(figure.date, null);
  assert.equal(figure.message, NO_DATA);
};

// The FR-42c formulas, written out once more for 40 per kg farm-gate and a given HarvestX price.
const expectedEarnings = async (quantity, harvestxPerKg) => {
  const [row] = await query(
    `WITH s AS (
       SELECT jsonb_object_agg(key, value) AS v FROM current_business_settings
     ),
     n AS (
       SELECT coalesce($1::numeric, (v ->> 'savings.default_sample_kg')::numeric) AS q,
              (v ->> 'savings.weight_deduction_pct')::numeric AS d,
              (v ->> 'savings.traditional_commission_pct')::numeric AS c,
              (v ->> 'savings.traditional_transport_per_kg')::numeric AS t,
              coalesce((v ->> 'savings.harvestx_commission_pct')::numeric,
                       (v ->> 'commission_rate')::numeric * 100) AS h
         FROM s
     ),
     a AS (SELECT *, round(40 * q, 2) AS tg, round($2::numeric * q, 2) AS hg FROM n),
     b AS (SELECT *, round(tg * d / 100, 2) AS wd, round(q * t, 2) AS tr,
                  round(hg * h / 100, 2) AS hc FROM a),
     e AS (SELECT *, round((tg - wd) * c / 100, 2) AS tc FROM b)
     SELECT tg::text, wd::text, tc::text, tr::text, (tg - wd - tc - tr)::text AS tn,
            hg::text, hc::text, (hg - hc)::text AS hn, trim_scale(q)::text AS q
       FROM e`,
    [quantity, harvestxPerKg],
  );
  return {
    quantity: row.q,
    earnings: {
      is_estimate: true,
      traditional: {
        gross: row.tg,
        weight_deduction: row.wd,
        commission: row.tc,
        transport: row.tr,
        net: row.tn,
      },
      harvestx: { gross: row.hg, commission: row.hc, net: row.hn },
    },
  };
};

before(async () => {
  await retireTestAccounts();
  ids = await seedIds();
  days = await priceDays();
  const [setting] = await query(
    `SELECT (value #>> '{}')::int AS n FROM current_business_settings
      WHERE key = 'savings.min_listings'`,
  );
  minListings = setting.n;
  upazila = await createUpazila(cleanup, GAZIPUR);
  dhakaMarket = await createMarket(cleanup, DHAKA, { isDhakaReference: true });
  localMarket = await createMarket(cleanup, GAZIPUR);
  markets.push(dhakaMarket, localMarket);
  full = await createCrop();
  empty = await createCrop();
  staleCrop = await createCrop();
  fewListings = await createCrop();
  farmer = await createFarmer(upazila, { cleanup });
  farmers.push(farmer.id);
  viewer = await createAccount({ cleanup });
  author = await createAdmin(['price_entries'], { cleanup });

  await addPrice(full, 'farm_gate', localMarket, '35.00', days.oldest_current);
  await addPrice(full, 'farm_gate', localMarket, '40.00', days.today);
  await addPrice(full, 'retail', dhakaMarket, '90.00', days.today);
  // A retail price outside the Dhaka reference markets is not the Dhaka retail price.
  await addPrice(full, 'retail', localMarket, '10.00', days.today);

  // 50, 60 and a maund price far above both, plus enough others to reach the minimum. The extra
  // pairs sit on both sides, so the median stays at 60 per kg.
  await addListing(full, '50.00');
  await addListing(full, '60.00');
  const [maund] = await query(
    'SELECT (70 * kg_equivalent)::numeric(14,2)::text AS price FROM units WHERE id = $1',
    [ids.other_unit_id],
  );
  await addListing(full, maund.price, { unit_id: ids.other_unit_id });
  for (let i = 3; i < minListings; i += 2) {
    await addListing(full, '1.00');
    await addListing(full, '999.00');
  }
  // Not priced, so it counts for nothing (FR-42b).
  await addListing(full, null);

  await addPrice(staleCrop, 'farm_gate', localMarket, '40.00', days.stale);
  await addPrice(staleCrop, 'retail', dhakaMarket, '90.00', days.stale);
  await addPrice(staleCrop, 'farm_gate', localMarket, '41.00', days.today);
  await query(
    `UPDATE price_entries SET is_expired = true, expired_at = now(), expired_reason = 'manual'
      WHERE crop_id = $1 AND observed_on = $2`,
    [staleCrop.id, days.today],
  );

  await addPrice(fewListings, 'farm_gate', localMarket, '40.00', days.today);
  for (let i = 1; i < minListings; i += 1) {
    await addListing(fewListings, '60.00');
  }
});

after(async () => {
  try {
    await removeListings(farmers);
    await removePriceEntries(markets);
    await cleanup.run();
    await retireTestAccounts();
  } finally {
    await closePool();
  }
});

describe('FR-42i who may read the view', () => {
  it('needs a login', async () => {
    for (const path of ['/price-gaps', `/crops/${full.id}/price-gap`]) {
      assert.equal((await api().get(`/api/v1${path}`)).status, 401, path);
    }
  });

  it('is open to every logged-in role', async () => {
    const users = [
      farmer,
      await createAccount({ cleanup, role: 'buyer' }),
      await createAccount({ cleanup, role: 'logistics_operator' }),
      await createAdmin([], { cleanup }),
      await createAccount({ cleanup, status: 'suspended' }),
    ];
    for (const user of users) {
      for (const path of ['/price-gaps', `/crops/${full.id}/price-gap`]) {
        assert.equal((await as(user, 'get', path)).status, 200, path);
      }
    }
  });
});

describe('FR-42 requests', () => {
  it('validates the crop id, the quantity and paging', async () => {
    for (const [path, field] of [
      ['/crops/abc/price-gap', 'id'],
      [`/crops/${full.id}/price-gap?quantity_kg=0`, 'quantity_kg'],
      [`/crops/${full.id}/price-gap?quantity_kg=-1`, 'quantity_kg'],
      [`/crops/${full.id}/price-gap?quantity_kg=1.2345`, 'quantity_kg'],
      [`/crops/${full.id}/price-gap?quantity_kg=1000001`, 'quantity_kg'],
      [`/crops/${full.id}/price-gap?quantity_kg=1&quantity_kg=2`, 'quantity_kg'],
      ['/price-gaps?limit=101', 'limit'],
      ['/price-gaps?page=0', 'page'],
    ]) {
      const res = await as(viewer, 'get', path);

      assert.equal(res.status, 422, `${path} ${JSON.stringify(res.body)}`);
      assert.deepEqual(fieldsIn(res), [field], path);
    }
  });

  it('answers 404 for an unknown or inactive crop', async () => {
    const retired = await createCrop();
    await query('UPDATE crops SET is_active = false WHERE id = $1', [retired.id]);

    for (const id of [2147483647, retired.id]) {
      const res = await as(viewer, 'get', `/crops/${id}/price-gap`);

      assert.equal(res.status, 404);
      assert.equal(res.body.code, 'CROP_NOT_FOUND');
    }
  });
});

describe('FR-42a, FR-42b, FR-42f the three prices', () => {
  it('shows each per kg with names in both languages, source, date and estimate label', async () => {
    const gap = await gapOf(full);

    assert.equal(gap.is_estimate, true);
    assert.equal(gap.crop_name_bn, full.name_bn);
    assert.equal(gap.crop_name_en, full.name_en);
    assert.equal(gap.farm_gate.price_per_kg, '40.0000');
    assert.equal(gap.farm_gate.source, 'test_source_farm_gate_40.00');
    assert.equal(gap.farm_gate.date, days.today);
    assert.equal(gap.farm_gate.market_name_bn, 'test_বাজার');
    assert.match(gap.farm_gate.market_name_en, /^test_market_/);
    assert.equal(gap.dhaka_retail.price_per_kg, '90.0000');
    assert.equal(gap.dhaka_retail.market_id, dhakaMarket);
    assert.equal(gap.harvestx.price_per_kg, '60.0000');
    assert.equal(gap.harvestx.price_label, 'listed_asking_prices');
    assert.equal(gap.harvestx.source, 'HarvestX listed asking prices');
    assert.equal(gap.harvestx.date, days.today);
    assert.equal(gap.harvestx.listing_count, Math.max(3, minListings + (1 - (minListings % 2))));
    for (const figure of [gap.farm_gate, gap.dhaka_retail, gap.harvestx]) {
      assert.equal(figure.is_estimate, true);
      assert.equal(figure.message, null);
    }
  });

  it('ignores stale and expired prices (FR-34d, FR-42g)', async () => {
    const gap = await gapOf(staleCrop);

    assertNoData(gap.farm_gate);
    assertNoData(gap.dhaka_retail);
    assert.equal(gap.earnings, null);
  });

  it('lists crops by page with both names', async () => {
    const first = await as(viewer, 'get', '/price-gaps?limit=100');
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const items = [...first.body.payload.items];
    for (let page = 2; page <= first.body.payload.pagination.total_pages; page += 1) {
      const res = await as(viewer, 'get', `/price-gaps?limit=100&page=${page}`);
      items.push(...res.body.payload.items);
    }
    const mine = items.find((item) => item.crop_id === full.id);
    const missing = items.find((item) => item.crop_id === empty.id);

    assert.equal(first.body.payload.is_estimate, true);
    assert.equal(items.length, first.body.payload.pagination.total);
    assert.equal(mine.crop_name_bn, full.name_bn);
    assert.equal(mine.crop_name_en, full.name_en);
    assert.equal(mine.farm_gate.price_per_kg, '40.0000');
    assert.equal(mine.dhaka_retail.price_per_kg, '90.0000');
    assert.equal(mine.harvestx.price_per_kg, '60.0000');
    assertNoData(missing.farm_gate);
    assertNoData(missing.dhaka_retail);
    assertNoData(missing.harvestx);
  });
});

describe('FR-42c, FR-42d earnings', () => {
  it('uses the default quantity when quantity_kg is left out', async () => {
    const gap = await gapOf(full);
    const expected = await expectedEarnings(null, '60');

    assert.equal(gap.is_default_quantity, true);
    assert.equal(gap.quantity_kg, expected.quantity);
    assert.deepEqual(gap.earnings, expected.earnings);
    assert.equal(gap.earnings_message, null);
  });

  it('uses the quantity the viewer sends', async () => {
    const gap = await gapOf(full, '?quantity_kg=12.345');
    const expected = await expectedEarnings('12.345', '60');

    assert.equal(gap.is_default_quantity, false);
    assert.equal(gap.quantity_kg, '12.345');
    assert.deepEqual(gap.earnings, expected.earnings);
  });

  it('returns every assumption with its source, date and estimate label', async () => {
    const { assumptions } = await gapOf(full);

    assert.deepEqual(Object.keys(assumptions).sort(), [
      'default_sample_kg',
      'harvestx_commission_pct',
      'min_listings',
      'traditional_commission_pct',
      'traditional_transport_per_kg',
      'weight_deduction_pct',
    ]);
    for (const assumption of Object.values(assumptions)) {
      assert.equal(typeof assumption.value, 'string');
      assert.match(assumption.source, /^business_settings:/);
      assert.match(assumption.date, /^\d{4}-\d{2}-\d{2}$/);
      assert.equal(assumption.is_estimate, true);
    }
    const [rate] = await query(
      `SELECT trim_scale(coalesce(
                (SELECT (value #>> '{}')::numeric FROM current_business_settings
                  WHERE key = 'savings.harvestx_commission_pct'),
                (SELECT (value #>> '{}')::numeric * 100 FROM current_business_settings
                  WHERE key = 'commission_rate')))::text AS pct`,
    );
    assert.equal(assumptions.harvestx_commission_pct.value, rate.pct);
  });
});

describe('FR-42g missing input', () => {
  it('gives no earnings when there is no data at all', async () => {
    const gap = await gapOf(empty, '?quantity_kg=500');

    assertNoData(gap.farm_gate);
    assertNoData(gap.dhaka_retail);
    assertNoData(gap.harvestx);
    assert.equal(gap.earnings, null);
    assert.equal(gap.earnings_message, NO_DATA);
  });

  it('gives no HarvestX price and no earnings below the minimum number of listings', async () => {
    const gap = await gapOf(fewListings);

    assert.equal(gap.farm_gate.price_per_kg, '40.0000');
    assertNoData(gap.harvestx);
    assert.equal(gap.harvestx.listing_count, minListings - 1);
    assert.equal(gap.earnings, null);
    assert.equal(gap.earnings_message, NO_DATA);
  });

  it('gives no earnings without a farm-gate price', async () => {
    const crop = await createCrop();
    for (let i = 0; i < minListings; i += 1) {
      await addListing(crop, '60.00');
    }

    const gap = await gapOf(crop);

    assert.equal(gap.harvestx.price_per_kg, '60.0000');
    assertNoData(gap.farm_gate);
    assert.equal(gap.earnings, null);
    assert.equal(gap.earnings_message, NO_DATA);
    // Before the crop can be removed.
    await removeListings(farmers);
  });
});
