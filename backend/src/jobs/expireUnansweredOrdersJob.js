import { withTx } from '../config/db.js';
import { ORDER_NOTIFICATIONS } from '../config/orders.js';
import { expireDueRequestedOrders } from '../models/orderModel.js';
import { insertStatusChange } from '../models/orderStatusHistoryModel.js';
import { notifyUser } from '../services/notificationService.js';

const BATCH_SIZE = 100;

// The history row and the notifications are written in the transaction that expires the order.
export const recordExpiry = async (client, order, { from, type }) => {
  await insertStatusChange(client, {
    orderId: order.id,
    kind: 'order',
    from,
    to: 'expired',
    actorType: 'system',
  });
  for (const userId of [order.buyer_id, order.farmer_id]) {
    await notifyUser(client, {
      userId,
      type,
      params: { order_id: order.id, order_number: order.order_number },
      entityType: 'order',
      entityId: order.id,
    });
  }
};

// FR-20c. Unanswered requests hold no stock (FR-20e), so there is nothing to release. Safe to
// run twice or on two servers: rows another run holds are skipped, and an expired order no
// longer matches.
export const runExpireUnansweredOrdersJob = async () => {
  let total = 0;
  let batch;
  do {
    batch = await withTx(async (client) => {
      const orders = await expireDueRequestedOrders(client, BATCH_SIZE);
      for (const order of orders) {
        await recordExpiry(client, order, {
          from: 'requested',
          type: ORDER_NOTIFICATIONS.expired,
        });
      }
      return orders.length;
    });
    total += batch;
  } while (batch === BATCH_SIZE);
  return total;
};
