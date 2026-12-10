import { withTx } from '../config/db.js';
import { findDueUnpaidOrderIds } from '../models/orderModel.js';
import { expireUnpaidOrder } from '../services/paymentService.js';

const BATCH_SIZE = 100;

// FR-23g, FR-20g, FR-17f. Each order is expired in its own transaction, locked after its
// aggregation pool like every other order change. Safe to run twice or on two servers: an order
// another run holds is skipped, and an expired order no longer matches. Ids are paged by key, so a
// run always ends even when some orders are skipped.
export const runExpireUnpaidOrdersJob = async () => {
  let expired = 0;
  let afterId = null;
  let ids;
  do {
    ids = await withTx((client) => findDueUnpaidOrderIds(client, { afterId, limit: BATCH_SIZE }));
    for (const orderId of ids) {
      if (await withTx((client) => expireUnpaidOrder(client, orderId))) {
        expired += 1;
      }
    }
    afterId = ids.at(-1) ?? afterId;
  } while (ids.length === BATCH_SIZE);
  return expired;
};
