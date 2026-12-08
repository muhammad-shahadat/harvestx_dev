import { formatDateTime, formatMoney, toLocaleDigits } from '@/lib/format';

/**
 * Every notification type the backend sends (frontend/API_NOTES.md section 7, plus the types found by
 * grepping `notifyUser|notifyStaff`). The text of each is `notifications.<type>` in bn.json and en.json.
 */
export const NOTIFICATION_TYPES = [
  'order.requested',
  'order.accepted',
  'order.rejected',
  'order.changes_proposed',
  'order.changes_confirmed',
  'order.changes_declined',
  'order.cancelled',
  'order.expired',
  'order.changes_expired',
  'order.delivery_plan_set',
  'order.delivery_plan_updated',
  'order.paid',
  'order.payment_expired',
  'order.cancellation_requested',
  'order.cancellation_approved',
  'order.cancellation_rejected',
  'order.ready_for_pickup',
  'order.delivery_accepted',
  'order.delivery_auto_accepted',
  'order.aggregation_confirmed',
  'order.aggregation_shortfall',
  'order.aggregation_waiting',
  'order.aggregation_expired',
  'order.cancelled_after_payment',
  'aggregation.threshold_reached',
  'aggregation.pool_reduced',
  'aggregation.pool_restored',
  'payment.failed',
  'payment.late_refund_required',
  'payment.late_received',
  'payment.discrepancy',
  'shipment.assigned',
  'shipment.run_cancelled',
  'shipment.pickup_failed',
  'shipment.picked_up',
  'shipment.in_transit',
  'shipment.delivery_attempted',
  'shipment.delivered',
  'shipment.rescheduled',
  'shipment.exception',
  'quantity_adjustment.recorded',
  'quantity_adjustment.decision_needed',
  'quantity_adjustment.approved',
  'quantity_adjustment.declined',
  'quantity_adjustment.extra_paid',
  'complaint.created',
  'complaint.response_added',
  'complaint.resolved',
  'refund.requested',
  'refund.approved',
  'refund.processed',
  'refund.failed',
  'payout.pending',
  'payout.processing',
  'payout.paid',
  'payout.failed',
  'payout.reversed',
  'payout_method.verified',
  'payout_method.rejected',
  'cancellation_request.created',
  'settlement.recovery_needed',
  'application.approved',
  'application.rejected',
  'application.correction_requested',
  'verification.withdrawn',
  'account.suspended',
  'account.banned',
  'account.reinstated',
  'listing.approved',
  'listing.rejected',
  'listing.changes_requested',
  'listing.removed',
  'listing.photo_approved',
  'listing.photo_replacement_required',
  'listing.photo_rejected',
  'report.resolved',
  'message.received',
  'demand_offer.received',
  'demand_offer.updated',
  'demand_offer.withdrawn',
  'demand_offer.listing_linked',
  'demand_offer.removed',
  'demand_request.removed',
  'support.reply_added',
  'support.status_changed',
  'support.assigned',
];

const KNOWN = new Set(NOTIFICATION_TYPES);

// The first of these that the notification carries is "the date" of the sentence.
const DATE_PARAMS = [
  'payment_deadline_at',
  'deadline_at',
  'answer_by',
  'wait_until',
  'pickup_window_start',
  'inspection_ends_at',
];

/**
 * Sentence for a notification in the current language.
 * Money goes through formatMoney, dates through formatDateTime, the order number is plain text,
 * and a `reason` is added at the end. An unknown type gets the fallback sentence, never the raw code.
 * @param {{ type: string, params?: object }} notification
 * @param {(key: string, options?: object) => string} t
 * @param {'bn' | 'en'} lang
 */
export function notificationText(notification, t, lang) {
  const params = notification?.params ?? {};
  const base = KNOWN.has(notification?.type)
    ? t(`notifications.${notification.type}`, {
        number: params.order_number ?? '',
        amount: params.amount ? formatMoney(params.amount, lang) : '',
        date: formatDateTime(params[DATE_PARAMS.find((key) => params[key])], lang),
        total: params.total_kg ? toLocaleDigits(params.total_kg, lang) : '',
        threshold: params.threshold_kg ? toLocaleDigits(params.threshold_kg, lang) : '',
        last4: params.account_last4 ? toLocaleDigits(params.account_last4, lang) : '',
      })
    : t('notifications.fallback');
  const reason = typeof params.reason === 'string' ? params.reason.trim() : '';
  return reason ? `${base} ${t('notifications.reasonPrefix')}: ${reason}` : base;
}
