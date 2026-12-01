import { TEST_PREFIX, testName } from './index.js';
import { query } from './auth.js';
import { DHAKA } from './data.js';

// price_entry_revisions is append-only, so a corrected entry and its market stay for ever. They all
// share this one market, which is inactive between runs.
const HISTORY_MARKET = `${TEST_PREFIX}price_history_market`;

export const createMarket = async (cleanup, districtId, { isDhakaReference = false } = {}) => {
  const [market] = await query(
    `INSERT INTO markets (name_bn, name_en, district_id, is_dhaka_reference)
     VALUES ('test_বাজার', $1, $2, $3)
     RETURNING id`,
    [testName('market'), districtId, isDhakaReference],
  );
  cleanup.track('markets', 'id', market.id);
  return market.id;
};

export const historyMarket = async () => {
  const [market] = await query(
    `INSERT INTO markets (name_bn, name_en, district_id)
     VALUES ('test_বাজার', $1, $2)
     ON CONFLICT (district_id, name_en) DO UPDATE SET is_active = true
     RETURNING id`,
    [HISTORY_MARKET, DHAKA],
  );
  return market.id;
};

export const retireHistoryMarket = async (marketId) => {
  await query(
    `UPDATE price_entries SET is_expired = true, expired_at = now(), expired_reason = 'manual'
      WHERE market_id = $1 AND NOT is_expired`,
    [marketId],
  );
  await query('UPDATE markets SET is_active = false WHERE id = $1', [marketId]);
};

// Entries without history. Run before the markets and crops they use are deleted.
export const removePriceEntries = async (marketIds) => {
  await query(
    `DELETE FROM price_entries p
      WHERE p.market_id = ANY($1::int[])
        AND NOT EXISTS (SELECT 1 FROM price_entry_revisions r WHERE r.price_entry_id = p.id)`,
    [marketIds],
  );
};

// Days around "today" in Dhaka, using the freshness window now in force.
export const priceDays = async () => {
  const [row] = await query(
    `SELECT dhaka_today()::text AS today,
            (dhaka_today() + 1)::text AS tomorrow,
            (dhaka_today() - days)::text AS oldest_current,
            (dhaka_today() - days - 1)::text AS stale
       FROM (SELECT (value #>> '{}')::int AS days
               FROM current_business_settings
              WHERE key = 'price_freshness_days') f`,
  );
  return row;
};
