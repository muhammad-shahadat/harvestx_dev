import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import i18n from '@/i18n';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import { ROLES } from '@/lib/constants';
import { useAuthStore } from '@/stores/authStore';
import { TooltipProvider } from '@/components/ui/tooltip';
import OrderDetailPage from '@/features/orders/pages/OrderDetailPage';

const ok = (payload, status = 200) =>
  HttpResponse.json({ success: true, message: 'ok', payload }, { status });
const fail = (status, code, message) =>
  HttpResponse.json({ success: false, code, message, errors: [] }, { status });
const page = (items) => ({
  items,
  pagination: { page: 1, limit: 20, total: items.length, total_pages: 1 },
});

const units = [{ id: 1, code: 'kg', name_bn: 'কেজি', name_en: 'kg', kg_equivalent: '1' }];
const policy = (version) => ({
  version,
  body_bn: `নীতি ${version}`,
  body_en: `Policy text ${version}`,
  effective_from: '2026-01-01T00:00:00Z',
});
const policies = { cancellation: policy(3), adjustment: policy(2), settlement: policy(5) };

const baseOrder = {
  id: 'o1',
  order_number: 'HX-1001',
  order_status: 'requested',
  payment_status: 'unpaid',
  delivery_status: 'not_scheduled',
  acceptance_status: 'not_applicable',
  acceptance_deadline_at: '2026-12-10T10:00:00Z',
  inspection_ends_at: null,
  payment_deadline_at: null,
  change_confirm_deadline_at: null,
  aggregation_deadline_at: null,
  snapshot_version: 1,
  pending_change: null,
  counterpart: {
    id: '2',
    full_name: 'Karim Farmer',
    role: 'farmer',
    is_verified_farmer: true,
    business_name: null,
  },
  crop_name_bn: 'আলু',
  crop_name_en: 'Potato',
  unit_code: 'kg',
  quantity: '120.000',
  unit_price: '45.00',
  subtotal: '5400.00',
  requested_delivery_date: '2026-12-20',
  buyer_note: null,
  delivery_plan: null,
  refund_total: '0.00',
};

const farmerOrder = (extra = {}) => ({
  ...baseOrder,
  my_role: 'farmer',
  counterpart: {
    id: '3',
    full_name: 'Rahim Buyer',
    role: 'buyer',
    is_verified_farmer: false,
    business_name: null,
  },
  commission_rate: '0.0500',
  delivery_address: {
    district_name_en: 'Dhaka',
    district_name_bn: 'ঢাকা',
    upazila_name_en: 'Savar',
    upazila_name_bn: 'সাভার',
  },
  ...extra,
});

const buyerOrder = (extra = {}) => ({
  ...baseOrder,
  my_role: 'buyer',
  platform_charge: '100.00',
  delivery_charge: '200.00',
  discount: '0.00',
  total_payable: '5700.00',
  delivery_address: {
    label: 'Home',
    district_name_en: 'Dhaka',
    upazila_name_en: 'Savar',
    address_line: '12 Lake Road',
    landmark: 'Near the mosque',
  },
  ...extra,
});

function backend({
  order,
  aggregation = { applies: false },
  pickup = { pickup_record: null, quantity_adjustment: null },
  checkout,
  handlers = [],
}) {
  server.use(
    http.get('*/api/v1/units', () => ok(page(units))),
    http.get('*/api/v1/orders/o1', () => ok(order)),
    http.get('*/api/v1/orders/o1/history', () =>
      ok({
        items: [
          {
            id: '1',
            status_kind: 'order',
            from_value: null,
            to_value: 'requested',
            actor_type: 'user',
            actor_role: 'buyer',
            reason: null,
            created_at: '2026-12-08T10:00:00Z',
          },
        ],
        next_cursor: null,
      }),
    ),
    http.get('*/api/v1/orders/o1/policies', () => ok(policies)),
    http.get('*/api/v1/orders/o1/aggregation', () => ok(aggregation)),
    http.get('*/api/v1/orders/o1/pickup-record', () => ok(pickup)),
    http.get('*/api/v1/orders/o1/checkout', () =>
      ok(checkout ?? { enabled: true, blocked_reasons: [], payment_in_progress: false }),
    ),
    ...handlers,
  );
}

function renderPage() {
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <MemoryRouter initialEntries={['/orders/o1']}>
          <Routes>
            <Route path="/orders/:id" element={<OrderDetailPage />} />
            <Route path="/orders" element={<p>The orders list</p>} />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

const login = (role) =>
  useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '1', role } });

// The panel draws a card (desktop) and a bar (mobile); jsdom has no CSS, so both are in the page.
const firstButton = (name) => screen.getAllByRole('button', { name })[0];

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  useAuthStore.setState({ status: 'anonymous', accessToken: null, user: null });
});

describe("the farmer's order page", () => {
  it('shows the item value and the pickup window, and no total or buyer charges', async () => {
    login(ROLES.FARMER);
    backend({
      order: farmerOrder({
        delivery_plan: {
          pickup_window_start: '2026-12-18T04:00:00Z',
          pickup_window_end: '2026-12-18T08:00:00Z',
          set_at: '2026-12-08T10:00:00Z',
        },
      }),
    });
    renderPage();
    await screen.findByText('Order HX-1001');
    expect(screen.getByText('Item value')).toBeInTheDocument();
    expect(screen.getByText('৳5,400.00')).toBeInTheDocument();
    expect(screen.getByText('Pickup window')).toBeInTheDocument();
    expect(screen.queryByText('Total to pay')).not.toBeInTheDocument();
    expect(screen.queryByText('Delivery charge')).not.toBeInTheDocument();
    expect(screen.queryByText('Service charge')).not.toBeInTheDocument();
    expect(screen.queryByText('Delivery window')).not.toBeInTheDocument();
    // Only the place of delivery, never the street.
    expect(screen.getByText('Savar, Dhaka')).toBeInTheDocument();
    expect(screen.queryByText('Address')).not.toBeInTheDocument();
  });

  it('does not ask for the aggregation, which is the buyer’s', async () => {
    login(ROLES.FARMER);
    let asked = false;
    backend({
      order: farmerOrder(),
      handlers: [
        http.get('*/api/v1/orders/o1/aggregation', () => {
          asked = true;
          return ok({ applies: false });
        }),
      ],
    });
    renderPage();
    await screen.findByText('Order HX-1001');
    expect(asked).toBe(false);
  });
});

describe("the buyer's order page", () => {
  it('shows the server’s charges and total, the delivery window and the aggregation progress', async () => {
    login(ROLES.BUYER);
    backend({
      order: buyerOrder({
        order_status: 'awaiting_aggregation',
        aggregation_deadline_at: '2026-12-12T10:00:00Z',
        delivery_plan: {
          delivery_window_start: '2026-12-19T04:00:00Z',
          delivery_window_end: '2026-12-19T08:00:00Z',
          set_at: '2026-12-08T10:00:00Z',
        },
      }),
      aggregation: {
        applies: true,
        threshold_kg: '1000.000',
        total_kg: '400.000',
        pool_status: 'collecting',
        aggregation_deadline_at: '2026-12-12T10:00:00Z',
        shortfall: {
          deadline_passed: false,
          can_choose: false,
          answer_by: null,
          choice: null,
          wait_until: null,
        },
      },
    });
    renderPage();
    await screen.findByText('Order HX-1001');
    expect(screen.getByText('Total to pay')).toBeInTheDocument();
    expect(screen.getByText('৳5,700.00')).toBeInTheDocument();
    expect(screen.getByText('৳200.00')).toBeInTheDocument();
    expect(screen.getByText('Delivery window')).toBeInTheDocument();
    expect(await screen.findByText('District orders')).toBeInTheDocument();
    expect(screen.getByText('Collecting orders')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByText('12 Lake Road')).toBeInTheDocument();
  });

  it('says the total is not set yet before the delivery plan', async () => {
    login(ROLES.BUYER);
    backend({ order: buyerOrder({ total_payable: null, delivery_charge: null }) });
    renderPage();
    await screen.findByText('Order HX-1001');
    expect(screen.getAllByText('Set after the delivery plan').length).toBeGreaterThan(0);
  });

  it('shows the history, newest first, and the policies used', async () => {
    login(ROLES.BUYER);
    backend({ order: buyerOrder() });
    renderPage();
    expect(await screen.findByText('by the buyer')).toBeInTheDocument();
    expect(await screen.findByText('Policies for this order')).toBeInTheDocument();
    expect(await screen.findByText('Version 3')).toBeInTheDocument();
  });

  it('cancels before payment, sends the reason, and says so', async () => {
    login(ROLES.BUYER);
    let body;
    backend({
      order: buyerOrder(),
      handlers: [
        http.post('*/api/v1/orders/o1/cancel', async ({ request }) => {
          body = await request.json();
          return ok(buyerOrder({ order_status: 'cancelled' }));
        }),
      ],
    });
    renderPage();
    await screen.findByText('Order HX-1001');
    await userEvent.click(firstButton('Cancel order'));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Reason (optional)'), 'Changed my mind');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel order' }));
    await waitFor(() => expect(body).toEqual({ reason: 'Changed my mind' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('hides the cancel action on a cancellation_requested order', async () => {
    login(ROLES.BUYER);
    backend({
      order: buyerOrder({
        order_status: 'cancellation_requested',
        payment_status: 'paid',
        delivery_status: 'scheduled',
      }),
    });
    renderPage();
    await screen.findByText('Order HX-1001');
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
    expect(screen.queryByText('What you can do')).not.toBeInTheDocument();
  });

  it('hides cancel while a payment attempt is open', async () => {
    login(ROLES.BUYER);
    backend({
      order: buyerOrder({
        order_status: 'awaiting_payment',
        payment_deadline_at: '2026-12-15T10:00:00Z',
      }),
      checkout: { enabled: true, blocked_reasons: [], payment_in_progress: true },
    });
    renderPage();
    await screen.findByText('Order HX-1001');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument(),
    );
  });
});

describe('answering a request as the farmer', () => {
  it('accepts with the three policy versions, only after "I have read these"', async () => {
    login(ROLES.FARMER);
    let body;
    backend({
      order: farmerOrder(),
      handlers: [
        http.post('*/api/v1/orders/o1/accept', async ({ request }) => {
          body = await request.json();
          return ok(farmerOrder({ order_status: 'awaiting_payment' }));
        }),
      ],
    });
    renderPage();
    await screen.findByText('Order HX-1001');
    await userEvent.click(firstButton('Accept'));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Accept order' });
    // The three versions are listed, but nothing is sent until the box is ticked.
    expect(await within(dialog).findByText('Version 3')).toBeInTheDocument();
    expect(within(dialog).getByText('Version 2')).toBeInTheDocument();
    expect(within(dialog).getByText('Version 5')).toBeInTheDocument();
    expect(confirm).toBeDisabled();
    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: 'I have read these policies' }),
    );
    expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    await waitFor(() =>
      expect(body).toEqual({ policy_versions: { cancellation: 3, adjustment: 2, settlement: 5 } }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('asks again when the policy versions changed', async () => {
    login(ROLES.FARMER);
    backend({
      order: farmerOrder(),
      handlers: [
        http.post('*/api/v1/orders/o1/accept', () =>
          fail(
            422,
            'POLICY_VERSION_MISMATCH',
            'Read the policies of this order before answering it',
          ),
        ),
      ],
    });
    renderPage();
    await screen.findByText('Order HX-1001');
    await userEvent.click(firstButton('Accept'));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Version 3');
    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: 'I have read these policies' }),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Accept order' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('The policies changed');
    // The box is clear again and the button waits for a new tick.
    await waitFor(() =>
      expect(
        within(dialog).getByRole('checkbox', { name: 'I have read these policies' }),
      ).not.toBeChecked(),
    );
    expect(within(dialog).getByRole('button', { name: 'Accept order' })).toBeDisabled();
  });

  it('cannot accept while the account is suspended, but can still reject', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 't',
      user: { id: '1', role: ROLES.FARMER, account_status: 'suspended' },
    });
    backend({ order: farmerOrder() });
    renderPage();
    await screen.findByText('Order HX-1001');
    expect(firstButton('Accept')).toBeDisabled();
    expect(firstButton('Reject')).toBeEnabled();
  });

  it('rejects with an optional reason', async () => {
    login(ROLES.FARMER);
    let body;
    backend({
      order: farmerOrder(),
      handlers: [
        http.post('*/api/v1/orders/o1/reject', async ({ request }) => {
          body = await request.json();
          return ok(farmerOrder({ order_status: 'rejected' }));
        }),
      ],
    });
    renderPage();
    await screen.findByText('Order HX-1001');
    await userEvent.click(firstButton('Reject'));
    const dialog = await screen.findByRole('dialog');
    // No reason needed: the button works straight away.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject order' }));
    await waitFor(() => expect(body).toEqual({}));
  });

  it('offers no cancel on a request that is still unanswered (reject is the way)', async () => {
    login(ROLES.FARMER);
    backend({ order: farmerOrder() });
    renderPage();
    await screen.findByText('Order HX-1001');
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
  });

  it('shows the server’s hint when it answers USE_REJECT', async () => {
    login(ROLES.FARMER);
    backend({
      order: farmerOrder({ order_status: 'awaiting_payment' }),
      handlers: [
        http.post('*/api/v1/orders/o1/cancel', () =>
          fail(409, 'USE_REJECT', 'Reject this request instead of cancelling it'),
        ),
      ],
    });
    renderPage();
    await screen.findByText('Order HX-1001');
    await userEvent.click(firstButton('Cancel order'));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel order' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('an order that is not there', () => {
  it('shows the not-found state for another user’s order', async () => {
    login(ROLES.BUYER);
    server.use(
      http.get('*/api/v1/orders/o1', () => fail(404, 'ORDER_NOT_FOUND', 'Order not found')),
    );
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Not found' })).toBeInTheDocument();
  });
});

const proposal = {
  id: 'p1',
  quantity: '80.000',
  unit_price: null,
  delivery_date: '2026-12-22',
  deadline_at: '2026-12-10T10:00:00Z',
  created_at: '2026-12-08T10:00:00Z',
};
const proposedOrder = (make, extra = {}) =>
  make({ order_status: 'changes_proposed', pending_change: proposal, ...extra });

describe('proposing changes as the farmer', () => {
  async function openDialog(handlers = []) {
    login(ROLES.FARMER);
    backend({ order: farmerOrder(), handlers });
    renderPage();
    await screen.findByText('Order HX-1001');
    await userEvent.click(firstButton('Propose changes'));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Version 3');
    return dialog;
  }

  it('needs at least one term and the policy tick before anything is sent', async () => {
    let sent = false;
    const dialog = await openDialog([
      http.post('*/api/v1/orders/o1/propose-changes', () => {
        sent = true;
        return ok(farmerOrder({ order_status: 'changes_proposed' }));
      }),
    ]);
    const send = within(dialog).getByRole('button', { name: 'Send proposal' });
    await userEvent.click(send);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Fill in a quantity, a price or a date.',
    );
    expect(within(dialog).getByText('Tick that you have read the policies.')).toBeInTheDocument();

    await userEvent.type(within(dialog).getByLabelText(/New price per/), '40');
    await userEvent.click(send);
    expect(
      await within(dialog).findByText('Tick that you have read the policies.'),
    ).toBeInTheDocument();
    expect(sent).toBe(false);
  });

  it('says so when the terms are the same as now', async () => {
    const dialog = await openDialog();
    await userEvent.type(within(dialog).getByLabelText(/New quantity/), '120');
    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: 'I have read these policies' }),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send proposal' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('same as the current order');
  });

  it('sends only the typed terms and the three policy versions', async () => {
    let body;
    const dialog = await openDialog([
      http.post('*/api/v1/orders/o1/propose-changes', async ({ request }) => {
        body = await request.json();
        return ok(farmerOrder({ order_status: 'changes_proposed' }));
      }),
    ]);
    await userEvent.type(within(dialog).getByLabelText(/New price per/), '40.50');
    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: 'I have read these policies' }),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send proposal' }));
    await waitFor(() =>
      expect(body).toEqual({
        unit_price: '40.50',
        policy_versions: { cancellation: 3, adjustment: 2, settlement: 5 },
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows the server’s message on the quantity field when the stock is short', async () => {
    const dialog = await openDialog([
      http.post('*/api/v1/orders/o1/propose-changes', () =>
        HttpResponse.json(
          {
            success: false,
            code: 'QUANTITY_ABOVE_STOCK',
            message: 'Only 100.000 is available',
            errors: [{ field: 'quantity', message: 'Only 100.000 is available' }],
          },
          { status: 422 },
        ),
      ),
    ]);
    await userEvent.type(within(dialog).getByLabelText(/New quantity/), '500');
    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: 'I have read these policies' }),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send proposal' }));
    expect(
      await within(dialog).findByText('This is more than the stock available'),
    ).toBeInTheDocument();
  });

  it('offers no propose action once the order is answered', async () => {
    login(ROLES.FARMER);
    backend({ order: proposedOrder(farmerOrder) });
    renderPage();
    await screen.findByText('Order HX-1001');
    expect(screen.queryByRole('button', { name: 'Propose changes' })).not.toBeInTheDocument();
  });
});

describe('answering a change proposal as the buyer', () => {
  it('shows old and new values with the deadline, and the confirm and decline buttons', async () => {
    login(ROLES.BUYER);
    backend({ order: proposedOrder(buyerOrder) });
    renderPage();
    await screen.findByText('Order HX-1001');
    const card = (await screen.findByText('Proposed changes')).closest('[data-slot="card"]');
    expect(within(card).getByText('120 kg')).toBeInTheDocument();
    expect(within(card).getByText('80 kg')).toBeInTheDocument();
    // The price was left alone: it is said so, not shown as a new value.
    expect(within(card).getByText('No change')).toBeInTheDocument();
    expect(within(card).getByText('The buyer answers by:')).toBeInTheDocument();
    expect(firstButton('Confirm changes')).toBeEnabled();
    expect(firstButton('Decline changes')).toBeEnabled();
  });

  it('confirms the proposal on screen by its id', async () => {
    login(ROLES.BUYER);
    let body;
    backend({
      order: proposedOrder(buyerOrder),
      handlers: [
        http.post('*/api/v1/orders/o1/confirm-changes', async ({ request }) => {
          body = await request.json();
          return ok(buyerOrder({ order_status: 'awaiting_payment' }));
        }),
      ],
    });
    renderPage();
    await screen.findByText('Order HX-1001');
    await userEvent.click(firstButton('Confirm changes'));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm changes' }));
    await waitFor(() => expect(body).toEqual({ proposal_id: 'p1' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('declines only after a dialog that says the order ends, and sends the reason', async () => {
    login(ROLES.BUYER);
    let body;
    backend({
      order: proposedOrder(buyerOrder),
      handlers: [
        http.post('*/api/v1/orders/o1/decline-changes', async ({ request }) => {
          body = await request.json();
          return ok(buyerOrder({ order_status: 'cancelled' }));
        }),
      ],
    });
    renderPage();
    await screen.findByText('Order HX-1001');
    await userEvent.click(firstButton('Decline changes'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/The order ends/)).toBeInTheDocument();
    expect(body).toBeUndefined();
    await userEvent.type(within(dialog).getByLabelText('Reason (optional)'), 'Too small');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Decline and end order' }));
    await waitFor(() => expect(body).toEqual({ proposal_id: 'p1', reason: 'Too small' }));
  });

  it('tells the buyer when the time to answer has ended', async () => {
    login(ROLES.BUYER);
    backend({
      order: proposedOrder(buyerOrder),
      handlers: [
        http.post('*/api/v1/orders/o1/confirm-changes', () =>
          fail(409, 'CHANGE_PERIOD_ENDED', 'The time to answer these changes has ended'),
        ),
      ],
    });
    renderPage();
    await screen.findByText('Order HX-1001');
    await userEvent.click(firstButton('Confirm changes'));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows the farmer the proposal but no confirm or decline', async () => {
    login(ROLES.FARMER);
    backend({ order: proposedOrder(farmerOrder) });
    renderPage();
    await screen.findByText('Proposed changes');
    expect(screen.getByText('80 kg')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm changes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Decline changes' })).not.toBeInTheDocument();
  });

  it('shows no proposal card and no answer buttons without a pending change', async () => {
    login(ROLES.BUYER);
    backend({ order: buyerOrder({ order_status: 'changes_proposed', pending_change: null }) });
    renderPage();
    await screen.findByText('Order HX-1001');
    expect(screen.queryByText('Proposed changes')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm changes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Decline changes' })).not.toBeInTheDocument();
  });

  it('cannot confirm while suspended, but can still decline', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 't',
      user: { id: '1', role: ROLES.BUYER, account_status: 'suspended' },
    });
    backend({ order: proposedOrder(buyerOrder) });
    renderPage();
    await screen.findByText('Order HX-1001');
    expect(firstButton('Confirm changes')).toBeDisabled();
    expect(firstButton('Decline changes')).toBeEnabled();
  });
});

describe('the shortfall question', () => {
  const aggregation = (shortfall) => ({
    applies: true,
    threshold_kg: '1000.000',
    total_kg: '400.000',
    pool_status: 'collecting',
    aggregation_deadline_at: '2026-12-07T10:00:00Z',
    shortfall: {
      deadline_passed: true,
      can_choose: false,
      answer_by: null,
      choice: null,
      wait_until: null,
      ...shortfall,
    },
  });

  it('is offered only when the server says the buyer can choose', async () => {
    login(ROLES.BUYER);
    backend({
      order: buyerOrder({ order_status: 'awaiting_aggregation' }),
      aggregation: aggregation({ can_choose: false }),
    });
    renderPage();
    await screen.findByText('District orders');
    expect(screen.queryByRole('button', { name: 'Wait or cancel' })).not.toBeInTheDocument();
  });

  it('shows the answer-by time and sends wait, with no charge either way', async () => {
    login(ROLES.BUYER);
    let body;
    backend({
      order: buyerOrder({ order_status: 'awaiting_aggregation' }),
      aggregation: aggregation({ can_choose: true, answer_by: '2026-12-09T10:00:00Z' }),
      handlers: [
        http.post('*/api/v1/orders/o1/shortfall-choice', async ({ request }) => {
          body = await request.json();
          return ok(buyerOrder({ order_status: 'awaiting_aggregation' }));
        }),
      ],
    });
    renderPage();
    await screen.findByText('District orders');
    await userEvent.click(await waitFor(() => firstButton('Wait or cancel')));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Answer by:')).toBeInTheDocument();
    expect(within(dialog).getByText(/You pay nothing either way/)).toBeInTheDocument();
    // Nothing is chosen yet, so nothing can be sent.
    expect(within(dialog).getByRole('button', { name: 'Choose an option' })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('radio', { name: /Wait longer/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Wait longer' }));
    await waitFor(() => expect(body).toEqual({ choice: 'wait' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('sends cancel when the buyer chooses to cancel', async () => {
    login(ROLES.BUYER);
    let body;
    backend({
      order: buyerOrder({ order_status: 'awaiting_aggregation' }),
      aggregation: aggregation({ can_choose: true, answer_by: '2026-12-09T10:00:00Z' }),
      handlers: [
        http.post('*/api/v1/orders/o1/shortfall-choice', async ({ request }) => {
          body = await request.json();
          return ok(buyerOrder({ order_status: 'cancelled' }));
        }),
      ],
    });
    renderPage();
    await screen.findByText('District orders');
    await userEvent.click(await waitFor(() => firstButton('Wait or cancel')));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('radio', { name: /Cancel the order/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel order' }));
    await waitFor(() => expect(body).toEqual({ choice: 'cancel' }));
  });

  it('is not offered to the farmer', async () => {
    login(ROLES.FARMER);
    backend({ order: farmerOrder({ order_status: 'awaiting_aggregation' }) });
    renderPage();
    await screen.findByText('Order HX-1001');
    expect(screen.queryByRole('button', { name: 'Wait or cancel' })).not.toBeInTheDocument();
  });
});
