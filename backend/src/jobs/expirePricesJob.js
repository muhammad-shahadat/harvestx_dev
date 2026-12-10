import { withTx } from '../config/db.js';
import { expireStalePriceEntries } from '../models/priceEntryModel.js';

const BATCH_SIZE = 500;

// FR-34d. Safe to run twice or on two servers: locked rows are skipped, expired rows no longer
// match.
export const runExpirePricesJob = async () => {
  let total = 0;
  let expired;
  do {
    expired = await withTx((client) => expireStalePriceEntries(client, BATCH_SIZE));
    total += expired;
  } while (expired === BATCH_SIZE);
  return total;
};
