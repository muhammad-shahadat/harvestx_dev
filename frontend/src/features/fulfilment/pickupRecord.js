/**
 * Which sentence describes a quantity adjustment (key under `fulfilment.record.outcome`), from the fields the server
 * sends: `kind` (shortage | excess), `within_tolerance` and `buyer_decision` (pending | approved | declined | null).
 * Returns null when there is no adjustment (the amount collected matched the order).
 */
export function adjustmentOutcome(adjustment) {
  if (!adjustment) return null;
  const within = adjustment.within_tolerance === true;
  if (adjustment.kind === 'shortage') return within ? 'shortageWithin' : 'shortageRefund';
  if (adjustment.kind === 'excess') {
    if (within) return 'excessWithin';
    if (adjustment.buyer_decision === 'approved') return 'excessApproved';
    if (adjustment.buyer_decision === 'declined') return 'excessDeclined';
    return 'excessPending';
  }
  return 'matched';
}
