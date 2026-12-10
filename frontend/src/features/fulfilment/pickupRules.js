import { ROLES } from '@/lib/constants';

/** Order statuses that take a pickup preparation (the backend's PREPARABLE_ORDER_STATUSES). */
const PREPARABLE_ORDER_STATUSES = ['awaiting_aggregation', 'awaiting_payment', 'confirmed'];
/** Delivery statuses before the goods are collected (BEFORE_PICKUP_DELIVERY_STATUSES). */
const BEFORE_PICKUP = ['not_scheduled', 'scheduled', 'ready_for_pickup'];
/** Payment statuses that count as paid (PAID_PAYMENT_STATUSES). */
const PAID = ['paid', 'partially_refunded'];

/** The farmer's pickup card is drawn for the order's farmer while the order can still be prepared. */
export function showsPickupCard(order) {
  return Boolean(
    order &&
      order.my_role === ROLES.FARMER &&
      PREPARABLE_ORDER_STATUSES.includes(order.order_status) &&
      BEFORE_PICKUP.includes(order.delivery_status),
  );
}

export const isPaid = (order) => PAID.includes(order?.payment_status);

/**
 * Why "Ready for pickup" cannot be pressed yet, or null when it can. The reasons are i18n keys under
 * `fulfilment.ready.blocked`. Pure: the server still decides.
 *
 * @param {object} args
 * @param {object} args.order GET /orders/:id
 * @param {object|null} args.preparation the saved preparation, or null
 * @param {boolean} [args.dirty] the form has changes that are not saved
 */
export function readyBlockedReason({ order, preparation, dirty = false }) {
  if (order.delivery_status === 'ready_for_pickup' || preparation?.ready_at) return 'alreadyReady';
  if (!isPaid(order)) return 'unpaid';
  if (order.order_status !== 'confirmed') return 'notInProgress';
  if (!preparation) return 'noPreparation';
  if (dirty) return 'unsaved';
  return null;
}
