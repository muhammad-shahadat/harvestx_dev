/**
 * The "next step" line of an order card: an i18n key under `orders.next.<role>.<status>` and its params.
 * Deadlines come from the server; dates are formatted by the caller.
 */
export function nextStep(order) {
  const role = order.my_role === 'farmer' ? 'farmer' : 'buyer';
  const status = order.order_status;
  const deadlines = {
    awaiting_payment: order.payment_deadline_at,
    changes_proposed: order.change_confirm_deadline_at,
    awaiting_aggregation: order.aggregation_deadline_at,
  };
  return { key: `orders.next.${role}.${status}`, deadline: deadlines[status] ?? null };
}
