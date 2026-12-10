import { withTx } from '../config/db.js';
import { expireDueDemandRequests } from '../models/demandRequestModel.js';

const BATCH_SIZE = 500;

// FR-41g. Safe to run twice or on two servers: locked rows are skipped, expired rows no longer
// match. Offers, chats and orders are left as they are.
export const runExpireDemandRequestsJob = async () => {
  let total = 0;
  let expired;
  do {
    expired = await withTx((client) => expireDueDemandRequests(client, BATCH_SIZE));
    total += expired;
  } while (expired === BATCH_SIZE);
  return total;
};
