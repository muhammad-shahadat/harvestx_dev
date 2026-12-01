// FR-34d. The job also expires any other stale entry in the database, which is what it is for.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { closePool, createCleanup, testName } from './helpers/index.js';
import { query } from './helpers/auth.js';
import { DHAKA } from './helpers/data.js';
import { createAccount } from './helpers/staff.js';
import { seedIds } from './helpers/listings.js';
import { createMarket, priceDays, removePriceEntries } from './helpers/prices.js';
import { runExpirePricesJob } from '../src/jobs/expirePricesJob.js';

const cleanup = createCleanup();
const markets = [];

after(async () => {
  try {
    await removePriceEntries(markets);
    await cleanup.run();
  } finally {
    await closePool();
  }
});

describe('job: auto-expire prices', () => {
  it('expires entries older than the window and is safe to run twice at once', async () => {
    const ids = await seedIds();
    const days = await priceDays();
    const admin = await createAccount({ cleanup, role: 'admin' });
    const market = await createMarket(cleanup, DHAKA);
    markets.push(market);
    const insert = async (observedOn) => {
      const [row] = await query(
        `INSERT INTO price_entries (price_type, crop_id, market_id, price, unit_id, observed_on,
                                    source, created_by)
         VALUES ('retail', $1, $2, 10, $3, $4, $5, $6)
         RETURNING id`,
        [ids.crop_id, market, ids.unit_id, observedOn, testName('source'), admin.id],
      );
      return row.id;
    };
    const stale = await insert(days.stale);
    const edge = await insert(days.oldest_current);
    const read = async (id) => {
      const [row] = await query(
        'SELECT is_expired, expired_reason, expired_at FROM price_entries WHERE id = $1',
        [id],
      );
      return row;
    };

    await Promise.all([runExpirePricesJob(), runExpirePricesJob()]);
    const first = await read(stale);
    await runExpirePricesJob();

    assert.equal(first.is_expired, true);
    assert.equal(first.expired_reason, 'auto');
    assert.deepEqual(await read(stale), first);
    assert.equal((await read(edge)).is_expired, false);
  });
});
