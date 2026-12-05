import { withTx } from '../config/db.js';
import { ORDER_NOTIFICATIONS } from '../config/orders.js';
import { expireDueChangeProposals } from '../models/orderChangeProposalModel.js';
import { recordExpiry } from './expireUnansweredOrdersJob.js';

const BATCH_SIZE = 100;

// FR-20d: no answer to proposed changes ends the order. Stock is reserved only when the buyer
// confirms (FR-20e), so there is nothing to release. Safe to run twice: locked rows are skipped
// and an answered proposal no longer matches.
export const runExpireUnconfirmedChangesJob = async () => {
  let total = 0;
  let batch;
  do {
    batch = await withTx(async (client) => {
      const orders = await expireDueChangeProposals(client, BATCH_SIZE);
      for (const order of orders) {
        await recordExpiry(client, order, {
          from: 'changes_proposed',
          type: ORDER_NOTIFICATIONS.changesExpired,
        });
      }
      return orders.length;
    });
    total += batch;
  } while (batch === BATCH_SIZE);
  return total;
};
