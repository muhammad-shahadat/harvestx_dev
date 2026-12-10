/** Delivery statuses in which the buyer may ask for a receipt code: the goods left the farm and have not arrived. */
export const RECEIPT_CODE_STATUSES = ['picked_up', 'in_transit', 'delivery_attempted'];

const SUCCESS = (payment) =>
  payment.status === 'succeeded' && (!payment.is_late || payment.late_resolution === 'reinstated');

/** The adjustment is an extra quantity beyond the tolerance, the only kind the buyer decides on. */
export const isDecidableExcess = (adjustment) =>
  Boolean(adjustment) && adjustment.kind === 'excess' && adjustment.within_tolerance === false;

/** The buyer's decision is still open. Shown only while the server says `pending`. */
export const isExcessPending = (adjustment) =>
  isDecidableExcess(adjustment) && adjustment.buyer_decision === 'pending';

/**
 * The buyer agreed to pay for the extra, so the order owes the difference. The server has no "difference due" field and
 * its checkout read answers ALREADY_PAID for a paid order, so this reads the payment attempts: the first full payment is
 * one succeeded attempt, the difference is a second. `payments` is the items of GET /orders/:id/payments, or undefined
 * while unknown (then nothing is offered). Counts attempts, never adds money.
 */
export function isDifferenceDue(adjustment, payments) {
  if (!isDecidableExcess(adjustment) || adjustment.buyer_decision !== 'approved') return false;
  if (!Array.isArray(payments)) return false;
  return payments.filter(SUCCESS).length < 2;
}

/** Time left until `endIso`, from `nowMs`. `expired` once the moment has passed or the date cannot be read. */
export function remainingTime(endIso, nowMs) {
  const end = Date.parse(endIso);
  if (!Number.isFinite(end)) return { expired: true, days: 0, hours: 0, minutes: 0, seconds: 0 };
  const total = Math.max(0, Math.floor((end - nowMs) / 1000));
  return {
    expired: total === 0,
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

/** The units to show: days and hours while a day or more is left, hours and minutes inside a day, minutes and seconds in the last hour. */
export function countdownUnits(parts) {
  const units = [];
  if (parts.days > 0) units.push(['day', parts.days]);
  if (parts.days > 0 || parts.hours > 0) units.push(['hour', parts.hours]);
  if (parts.days === 0) units.push(['minute', parts.minutes]);
  if (parts.days === 0 && parts.hours === 0) units.push(['second', parts.seconds]);
  return units;
}
