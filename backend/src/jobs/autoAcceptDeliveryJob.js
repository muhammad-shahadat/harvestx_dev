import { withTx } from '../config/db.js';
import { findDueInspectionOrderIds } from '../models/orderModel.js';
import { autoAcceptDelivery } from '../services/acceptanceService.js';

const BATCH_SIZE = 100;

// FR-30d, FR-31g. Each order is accepted and its statement written in its own transaction. Safe to
// run twice or on two servers: an order another run holds is skipped, and an accepted order no
// longer matches. Ids are paged by key, so a run always ends even when some orders are skipped.
export const runAutoAcceptDeliveryJob = async () => {
  let accepted = 0;
  let afterId = null;
  let ids;
  do {
    ids = await withTx((client) =>
      findDueInspectionOrderIds(client, { afterId, limit: BATCH_SIZE }),
    );
    for (const orderId of ids) {
      if (await withTx((client) => autoAcceptDelivery(client, orderId))) {
        accepted += 1;
      }
    }
    afterId = ids.at(-1) ?? afterId;
  } while (ids.length === BATCH_SIZE);
  return accepted;
};
