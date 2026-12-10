import { describe, expect, it } from 'vitest';
import { ORDER_ACTIONS as A, getOrderActions } from '@/features/orders/orderActions';

const order = (extra = {}) => ({
  id: 'o1',
  my_role: 'buyer',
  order_status: 'requested',
  payment_status: 'unpaid',
  delivery_status: 'not_scheduled',
  acceptance_status: 'not_applicable',
  pending_change: null,
  ...extra,
});

const excess = (decision, extra = {}) => ({
  id: 'q1',
  kind: 'excess',
  within_tolerance: false,
  buyer_decision: decision,
  ...extra,
});
const payment = (status = 'succeeded', extra = {}) => ({ status, is_late: false, ...extra });
const NOW = Date.parse('2030-01-10T00:00:00Z');

const sorted = (list) => [...list].sort();

describe('getOrderActions by role and status', () => {
  const cases = [
    ['farmer, requested', { my_role: 'farmer' }, {}, [A.ACCEPT, A.REJECT, A.PROPOSE_CHANGES]],
    ['buyer, requested', { my_role: 'buyer' }, {}, [A.CANCEL]],
    [
      'farmer, changes proposed',
      { my_role: 'farmer', order_status: 'changes_proposed' },
      {},
      [A.CANCEL],
    ],
    [
      'buyer, changes proposed with a proposal',
      { order_status: 'changes_proposed', pending_change: { id: 'p1' } },
      {},
      [A.CONFIRM_CHANGES, A.DECLINE_CHANGES, A.CANCEL],
    ],
    [
      'buyer, changes proposed, no proposal read',
      { order_status: 'changes_proposed' },
      {},
      [A.CANCEL],
    ],
    [
      'buyer, waiting for district orders',
      { order_status: 'awaiting_aggregation' },
      {},
      [A.CANCEL],
    ],
    [
      'buyer, shortfall question open',
      { order_status: 'awaiting_aggregation' },
      { aggregation: { shortfall: { can_choose: true } } },
      [A.SHORTFALL_CHOICE, A.CANCEL],
    ],
    [
      'buyer, awaiting payment, checkout open',
      { order_status: 'awaiting_payment' },
      { checkout: { enabled: true, payment_in_progress: false } },
      [A.PAY, A.CANCEL],
    ],
    [
      'buyer, awaiting payment, checkout blocked',
      { order_status: 'awaiting_payment' },
      { checkout: { enabled: false, payment_in_progress: false } },
      [A.CANCEL],
    ],
    [
      'buyer, awaiting payment, an attempt is open',
      { order_status: 'awaiting_payment' },
      { checkout: { enabled: true, payment_in_progress: true } },
      [A.PAY],
    ],
    [
      'farmer, awaiting payment',
      { my_role: 'farmer', order_status: 'awaiting_payment' },
      {},
      [A.CANCEL],
    ],
    [
      'buyer, confirmed and paid',
      { order_status: 'confirmed', payment_status: 'paid', delivery_status: 'scheduled' },
      {},
      [A.REQUEST_CANCELLATION],
    ],
    [
      'farmer, confirmed and paid',
      { my_role: 'farmer', order_status: 'confirmed', payment_status: 'paid' },
      {},
      [A.REQUEST_CANCELLATION],
    ],
    [
      'buyer, paid, a quantity adjustment waits for the decision',
      { order_status: 'confirmed', payment_status: 'paid', delivery_status: 'picked_up' },
      { pickupRecord: { quantity_adjustment: excess('pending') } },
      [A.DECIDE_ADJUSTMENT, A.SHOW_RECEIPT_CODE, A.REQUEST_CANCELLATION],
    ],
    [
      'buyer, paid, the adjustment is decided',
      { order_status: 'confirmed', payment_status: 'paid' },
      {
        pickupRecord: { quantity_adjustment: excess('approved') },
        payments: [payment(), payment()],
      },
      [A.REQUEST_CANCELLATION],
    ],
    [
      'farmer is never asked for the buyer’s adjustment decision',
      { my_role: 'farmer', order_status: 'confirmed', payment_status: 'paid' },
      { pickupRecord: { quantity_adjustment: excess('pending') } },
      [A.REQUEST_CANCELLATION],
    ],
    [
      'paid and delivered',
      { order_status: 'confirmed', payment_status: 'paid', delivery_status: 'delivered' },
      {},
      [],
    ],
    [
      'buyer, an excess within the tolerance is never decided',
      { order_status: 'confirmed', payment_status: 'paid', delivery_status: 'picked_up' },
      { pickupRecord: { quantity_adjustment: excess('pending', { within_tolerance: true }) } },
      [A.SHOW_RECEIPT_CODE, A.REQUEST_CANCELLATION],
    ],
    [
      'buyer, extra approved and not yet paid',
      { order_status: 'confirmed', payment_status: 'paid', delivery_status: 'picked_up' },
      { pickupRecord: { quantity_adjustment: excess('approved') }, payments: [payment()] },
      [A.PAY_DIFFERENCE, A.SHOW_RECEIPT_CODE, A.REQUEST_CANCELLATION],
    ],
    [
      'buyer, extra approved, payments not read yet',
      { order_status: 'confirmed', payment_status: 'paid', delivery_status: 'picked_up' },
      { pickupRecord: { quantity_adjustment: excess('approved') } },
      [A.SHOW_RECEIPT_CODE, A.REQUEST_CANCELLATION],
    ],
    [
      'buyer, delivered and inspection still running',
      {
        order_status: 'confirmed',
        payment_status: 'paid',
        delivery_status: 'delivered',
        acceptance_status: 'pending',
        inspection_ends_at: '2030-01-11T00:00:00Z',
      },
      { now: NOW },
      [A.ACCEPT_DELIVERY, A.REPORT_PROBLEM],
    ],
    [
      'buyer, delivered and the inspection ended',
      {
        order_status: 'confirmed',
        payment_status: 'paid',
        delivery_status: 'delivered',
        acceptance_status: 'pending',
        inspection_ends_at: '2030-01-09T00:00:00Z',
      },
      { now: NOW },
      [],
    ],
    [
      'buyer, delivery already accepted',
      {
        order_status: 'completed',
        payment_status: 'paid',
        delivery_status: 'delivered',
        acceptance_status: 'accepted',
      },
      { now: NOW },
      [],
    ],
    [
      'farmer is never offered the receipt code or the acceptance',
      {
        my_role: 'farmer',
        order_status: 'confirmed',
        payment_status: 'paid',
        delivery_status: 'delivered',
        acceptance_status: 'pending',
        inspection_ends_at: '2030-01-11T00:00:00Z',
      },
      { now: NOW },
      [],
    ],
    [
      'a cancellation request is already waiting',
      { order_status: 'cancellation_requested', payment_status: 'paid' },
      {},
      [],
    ],
    [
      'completed',
      { order_status: 'completed', payment_status: 'paid', delivery_status: 'delivered' },
      {},
      [],
    ],
    ['cancelled', { order_status: 'cancelled' }, {}, []],
    ['rejected', { my_role: 'farmer', order_status: 'rejected' }, {}, []],
    ['expired', { order_status: 'expired' }, {}, []],
  ];

  it.each(cases)('%s', (_name, orderFields, extra, expected) => {
    expect(sorted(getOrderActions({ order: order(orderFields), ...extra }))).toEqual(
      sorted(expected),
    );
  });

  it('offers nothing without an order', () => {
    expect(getOrderActions({})).toEqual([]);
  });

  it('never offers cancel on a cancellation_requested order, for either party', () => {
    for (const my_role of ['buyer', 'farmer']) {
      const list = getOrderActions({
        order: order({ my_role, order_status: 'cancellation_requested', payment_status: 'paid' }),
      });
      expect(list).not.toContain(A.CANCEL);
      expect(list).not.toContain(A.REQUEST_CANCELLATION);
    }
  });

  it('a pending payment blocks cancel even before the checkout is read', () => {
    const list = getOrderActions({
      order: order({ order_status: 'awaiting_payment', payment_status: 'pending' }),
    });
    expect(list).not.toContain(A.CANCEL);
  });
});
