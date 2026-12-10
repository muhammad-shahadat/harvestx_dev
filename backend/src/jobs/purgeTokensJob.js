import { withTx } from '../config/db.js';
import { deleteExpiredAuthTokens } from '../models/authTokenModel.js';

const BATCH_SIZE = 500;

// Safe to run twice or on two servers: locked rows are skipped, deleted rows are gone.
export const runPurgeTokensJob = async () => {
  let total = 0;
  let deleted;
  do {
    // A transaction per batch keeps locks short after a long backlog.
    deleted = await withTx((client) => deleteExpiredAuthTokens(client, BATCH_SIZE));
    total += deleted;
  } while (deleted === BATCH_SIZE);
  return total;
};
