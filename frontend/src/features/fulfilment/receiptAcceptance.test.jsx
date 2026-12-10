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
const page = (items) => ({
  items,
  pagination: { page: 1, limit: 100, total: items.length, total_pages: 1 },
});
const policy = { version: 1, body_bn: 'নীতি', body_en: 'Policy', effective_from: '2026-01-01T00:00:00Z' };

const order = (extra = {}) => ({
  id: 'o1',
  order_number: 'HX-1001',
  my_role: 'buyer',
  order_status: 'confirmed',
  payment_status: 'paid',
  delivery_status: 'in_transit',
  acceptance_status: 'not_applicable',
  inspection_ends_at: null,
  snapshot_version: 2,
  pending_change: null,
  counterpart: { id: '2', full_name: 'Karim Farmer', role: 'farmer', is_verified_farmer: true },
  crop_name_bn: 'আলু',
  crop_name_en: 'Potato',
  unit_code: 'kg',
  quantity: '120.000',
  unit_price: '45.00',
  subtotal: '5400.00',
  platform_charge: '100.00',
  delivery_charge: '200.00',
  discount: '0.00',
  total_payable: '5700.00',
  requested_delivery_date: '2030-01-20',
  delivery_plan: null,
  delivery_address: { district_name_en: 'Dhaka', upazila_name_en: 'Savar' },
  refund_total: '0.00',
  ...extra,
});

const excess = (decision) => ({
  id: 'q1',
  kind: 'excess',
  ordered_qty: '120.000',
  actual_qty: '140.000',
  within_tolerance: false,
  extra_charge: '900.00',
  buyer_decision: decision,
  price_adjustment: null,
});

function backend({ theOrder = order(), adjustment = null, handlers = [] } = {}) {
  const calls = { code: 0, accept: 0, approve: 0, decline: 0 };
  server.use(
    ...handlers,
    http.get('*/api/v1/units', () => ok(page([{ id: '1', code: 'kg', name_bn: 'কেজি', name_en: 'kg' }]))),
    http.get('*/api/v1/orders/o1', () => ok(theOrder)),
    http.get('*/api/v1/orders/o1/history', () => ok({ items: [], next_cursor: null })),
    http.get('*/api/v1/orders/o1/policies', () =>
      ok({ cancellation: policy, adjustment: policy, settlement: policy }),
    ),
    http.get('*/api/v1/orders/o1/aggregation', () => ok({ applies: false })),
    http.get('*/api/v1/orders/o1/pickup-record', () =>
      ok({ pickup_record: null, quantity_adjustment: adjustment }),
    ),
    http.get('*/api/v1/orders/o1/shipment', () =>
      ok({
        order_id: 'o1',
        my_role: 'buyer',
        delivery_status: theOrder.delivery_status,
        schedule: null,
        shipment: null,
        events: [],
      }),
    ),
    http.get('*/api/v1/orders/o1/payments', () => ok(page([{ id: 'p1', status: 'succeeded', is_late: false }]))),
    http.get('*/api/v1/orders/o1/invoices', () => ok(page([]))),
    http.get('*/api/v1/orders/o1/refunds', () => ok(page([]))),
    http.post('*/api/v1/orders/o1/receipt-code', () => {
      calls.code += 1;
      return ok({ order_id: 'o1', shipment_id: 's1', code: '482913' }, 201);
    }),
    http.post('*/api/v1/orders/o1/accept-delivery', () => {
      calls.accept += 1;
      return ok(order({ order_status: 'completed', acceptance_status: 'accepted' }));
    }),
    http.post('*/api/v1/quantity-adjustments/q1/approve', () => {
      calls.approve += 1;
      return ok({ quantity_adjustment: excess('approved'), snapshot_version: 3, amount_due: '900.00' });
    }),
    http.post('*/api/v1/quantity-adjustments/q1/decline', () => {
      calls.decline += 1;
      return ok({ quantity_adjustment: excess('declined') });
    }),
  );
  return calls;
}

function renderPage() {
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <MemoryRouter initialEntries={['/orders/o1']}>
          <Routes>
            <Route path="/orders/:id" element={<OrderDetailPage />} />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

// The panel is drawn twice (desktop card, mobile bar); jsdom shows both.
const button = async (name) => (await screen.findAllByRole('button', { name }))[0];

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  useAuthStore.setState({
    status: 'authenticated',
    accessToken: 't',
    user: { id: '1', role: ROLES.BUYER },
  });
});

describe('the receipt code', () => {
  it('is shown once and gone after the dialog is closed', async () => {
    const calls = backend();
    renderPage();
    const user = userEvent.setup();

    await user.click(await button('Show receipt code'));
    const dialog = await screen.findByRole('dialog');
    // The warning comes before any code exists, and nothing was requested yet.
    expect(within(dialog).getByText(/replaces any earlier code/i)).toBeInTheDocument();
    expect(calls.code).toBe(0);
    expect(screen.queryByTestId('receipt-code')).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Get code' }));
    expect(await screen.findByTestId('receipt-code')).toHaveTextContent('482913');
    expect(calls.code).toBe(1);

    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Opening it again asks for a new code; the old digits are not kept anywhere.
    await user.click(await button('Show receipt code'));
    expect(screen.queryByTestId('receipt-code')).not.toBeInTheDocument();
    expect(screen.queryByText('482913')).not.toBeInTheDocument();
    expect(calls.code).toBe(1);
  });

  it('is not offered to the farmer', async () => {
    useAuthStore.setState({ user: { id: '2', role: ROLES.FARMER } });
    backend({ theOrder: order({ my_role: 'farmer' }) });
    renderPage();
    await screen.findByText(/HX-1001/);
    expect(screen.queryByRole('button', { name: 'Show receipt code' })).not.toBeInTheDocument();
  });
});

describe('accepting the delivery', () => {
  const delivered = () =>
    order({
      delivery_status: 'delivered',
      acceptance_status: 'pending',
      inspection_ends_at: '2099-01-01T00:00:00Z',
    });

  it('asks for confirmation and sends nothing until it is given', async () => {
    const calls = backend({ theOrder: delivered() });
    renderPage();
    const user = userEvent.setup();

    expect(await screen.findByText('Check your delivery')).toBeInTheDocument();
    expect(screen.getByRole('timer')).toBeInTheDocument();

    await user.click(await button('Accept delivery'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Accept this delivery?')).toBeInTheDocument();
    expect(calls.accept).toBe(0);

    await user.click(within(dialog).getByRole('button', { name: 'Accept delivery' }));
    await waitFor(() => expect(calls.accept).toBe(1));
  });

  it('cancelling the dialog sends nothing', async () => {
    const calls = backend({ theOrder: delivered() });
    renderPage();
    const user = userEvent.setup();
    await user.click(await button('Accept delivery'));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls.accept).toBe(0);
  });

  it('offers "Report a problem" as a link to the complaint form', async () => {
    backend({ theOrder: delivered() });
    renderPage();
    const [link] = await screen.findAllByRole('link', { name: 'Report a problem' });
    expect(link).toHaveAttribute('href', '/orders/o1/complaint');
  });

  it('offers neither button once the inspection ended', async () => {
    backend({ theOrder: { ...delivered(), inspection_ends_at: '2020-01-01T00:00:00Z' } });
    renderPage();
    await screen.findByText(/HX-1001/);
    expect(screen.queryByRole('button', { name: 'Accept delivery' })).not.toBeInTheDocument();
    expect(screen.queryByText('Check your delivery')).not.toBeInTheDocument();
  });
});

describe('the excess decision', () => {
  it('shows the facts and both choices while the decision is pending', async () => {
    const calls = backend({ adjustment: excess('pending') });
    renderPage();
    const user = userEvent.setup();

    expect(await screen.findByText('More goods than you ordered')).toBeInTheDocument();
    await user.click(await button('Decide on the extra'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Quantity ordered')).toBeInTheDocument();
    expect(within(dialog).getByText('Quantity collected')).toBeInTheDocument();
    expect(within(dialog).getByText(/900\.00/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Decline the extra' }));
    await waitFor(() => expect(calls.decline).toBe(1));
    expect(calls.approve).toBe(0);
  });

  it('moves on to paying the difference after approving', async () => {
    const calls = backend({ adjustment: excess('pending') });
    renderPage();
    const user = userEvent.setup();
    await user.click(await button('Decide on the extra'));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Pay for the extra' }));
    await waitFor(() => expect(calls.approve).toBe(1));
    expect(await screen.findByText('Pay the difference', { selector: '[role="dialog"] *' })).toBeInTheDocument();
  });

  it.each(['approved', 'declined'])('does not ask again once it is %s', async (decision) => {
    backend({ adjustment: excess(decision) });
    renderPage();
    await screen.findByText(/HX-1001/);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Decide on the extra' })).not.toBeInTheDocument(),
    );
  });
});
