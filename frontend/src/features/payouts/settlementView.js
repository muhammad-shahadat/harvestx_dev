import { ROLES } from '@/lib/constants';

/**
 * Whether the farmer's order page has a settlement card: the goods were delivered (so a statement is coming or here), or
 * the order is complete. The server answers 404 to the buyer, so only the farmer asks.
 */
export function showsSettlement(order) {
  if (!order || order.my_role !== ROLES.FARMER) return false;
  return order.delivery_status === 'delivered' || order.order_status === 'completed';
}

/** What the card tells the farmer while there is no statement yet: 'complained' (waiting for the decision) or 'waiting'. */
export function settlementWaitingKind(order) {
  return order?.acceptance_status === 'complained' ? 'complained' : 'waiting';
}

/**
 * A rate as the server sends it ("0.0500") written as a percent ("5"): the decimal point moves two places in the text, so
 * no float is made. Anything that is not a plain decimal comes back unchanged.
 */
export function ratePercent(rate) {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(rate ?? '').trim());
  if (!match) return rate ?? '';
  const [, whole, fraction = ''] = match;
  const padded = fraction.padEnd(2, '0');
  const integer = `${whole}${padded.slice(0, 2)}`.replace(/^0+(?=\d)/, '');
  const decimals = padded.slice(2).replace(/0+$/, '');
  return decimals ? `${integer}.${decimals}` : integer;
}
