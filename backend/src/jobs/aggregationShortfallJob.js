import { withTx } from '../config/db.js';
import { lockPoolsWithShortfallWork } from '../models/aggregationPoolModel.js';
import { processShortfallPool } from '../services/aggregationService.js';

const BATCH_SIZE = 20;

// FR-18b, FR-18c, FR-20g. Per pool, in the pool's own lock: orders whose wait or answer period is
// over expire and release their stock, and buyers past the deadline are asked to wait or cancel.
// Safe to run twice or on two servers: a locked pool is skipped, and a processed pool no longer
// matches, so the loop also ends.
export const runAggregationShortfallJob = async () => {
  const totals = { pools: 0, expired: 0, prompted: 0 };
  let batch;
  do {
    batch = await withTx(async (client) => {
      const poolIds = await lockPoolsWithShortfallWork(client, BATCH_SIZE);
      for (const poolId of poolIds) {
        const done = await processShortfallPool(client, poolId);
        totals.expired += done.expired;
        totals.prompted += done.prompted;
      }
      return poolIds.length;
    });
    totals.pools += batch;
  } while (batch === BATCH_SIZE);
  return totals;
};
