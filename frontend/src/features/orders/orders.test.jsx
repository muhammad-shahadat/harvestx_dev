import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import i18n from '@/i18n';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import { ROLES } from '@/lib/constants';
import { useAuthStore } from '@/stores/authStore';
import NewOrderPage from '@/features/orders/pages/NewOrderPage';
import OrdersPage from '@/features/orders/pages/OrdersPage';

const ok = (payload, status = 200) =>
  HttpResponse.json({ success: true, message: 'ok', payload }, { status });
const fail = (status, code, message, errors = []) =>
  HttpResponse.json({ success: false, code, message, errors }, { status });
const page = (items) => ({
  items,
  pagination: { page: 1, limit: 20, total: items.length, total_pages: 1 },
});

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

function renderAt(path, element, route) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={route} element={element} />
          {route !== '/orders' && <Route path="/orders" element={<p>The orders list</p>} />}
        </Routes>
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const units = [{ id: 1, code: 'kg', name_bn: 'কেজি', name_en: 'kg', kg_equivalent: '1' }];

const order = (extra = {}) => ({
  id: 'o1',
  order_number: 'HX-1001',
  my_role: 'buyer',
  order_status: 'requested',
  payment_status: 'unpaid',
  delivery_status: 'not_scheduled',
  acceptance_status: 'not_applicable',
  payment_deadline_at: null,
  change_confirm_deadline_at: null,
  aggregation_deadline_at: null,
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
  ...extra,
});

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  server.use(http.get('*/api/v1/units', () => ok(page(units))));
});

describe('orders list', () => {
  function useOrders(items = [order()]) {
    const requests = [];
    server.use(
      http.get('*/api/v1/orders', ({ request }) => {
        requests.push(new URL(request.url).searchParams);
        return ok(page(items));
      }),
    );
    return requests;
  }

  it('each tab sends exactly one status, and All sends none', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 't',
      user: { id: '1', role: ROLES.BUYER },
    });
    const requests = useOrders();
    renderAt('/orders', <OrdersPage />, '/orders');
    await screen.findByText('HX-1001');
    expect(requests.at(-1).getAll('status')).toEqual([]);

    const tabs = {
      Requested: 'requested',
      'Awaiting payment': 'awaiting_payment',
      Confirmed: 'confirmed',
      Completed: 'completed',
      Cancelled: 'cancelled',
    };
    for (const [name, status] of Object.entries(tabs)) {
      await userEvent.click(screen.getByRole('tab', { name }));
      await waitFor(() => expect(requests.at(-1).getAll('status')).toEqual([status]));
      expect(screen.getByTestId('where').textContent).toContain(`status=${status}`);
    }
    await userEvent.click(screen.getByRole('tab', { name: 'All' }));
    // All was loaded first, so it is served from the cache: the proof is the URL, which has no status.
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/orders$/));
    expect(requests.every((params) => params.getAll('status').length <= 1)).toBe(true);
  });

  it('"Other" holds one status at a time and a status in the URL opens its tab', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 't',
      user: { id: '1', role: ROLES.BUYER },
    });
    const requests = useOrders();
    renderAt('/orders?status=rejected&page=3', <OrdersPage />, '/orders');
    await screen.findByText('HX-1001');
    expect(requests[0].getAll('status')).toEqual(['rejected']);
    expect(screen.getByRole('tab', { name: 'Other', selected: true })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Other status' })).toHaveTextContent('Rejected');
  });

  it('ignores a status that is not an order status', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 't',
      user: { id: '1', role: ROLES.BUYER },
    });
    const requests = useOrders();
    renderAt('/orders?status=bogus', <OrdersPage />, '/orders');
    await screen.findByText('HX-1001');
    expect(requests[0].getAll('status')).toEqual([]);
  });

  it("the farmer's card shows the item value and never a total", async () => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 't',
      user: { id: '2', role: ROLES.FARMER },
    });
    useOrders([
      order({
        my_role: 'farmer',
        counterpart: { id: '1', full_name: 'Rahim Buyer', role: 'buyer', business_name: null },
      }),
    ]);
    renderAt('/orders', <OrdersPage />, '/orders');
    expect(await screen.findByText('Item value:')).toBeInTheDocument();
    expect(screen.getByText('৳5,400.00')).toBeInTheDocument();
    expect(screen.queryByText('Total:')).toBeNull();
    expect(screen.queryByText('Set after the delivery plan')).toBeNull();
    expect(screen.getByText('Rahim Buyer')).toBeInTheDocument();
    expect(screen.getByText('Accept, reject or propose changes.')).toBeInTheDocument();
  });

  it('the buyer card shows total_payable, or a placeholder while it is null', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 't',
      user: { id: '1', role: ROLES.BUYER },
    });
    useOrders([
      order({ id: 'o1', order_number: 'HX-1001', total_payable: null }),
      order({
        id: 'o2',
        order_number: 'HX-1002',
        total_payable: '5650.00',
        order_status: 'awaiting_payment',
        payment_deadline_at: '2026-12-09T10:00:00.000Z',
      }),
    ]);
    renderAt('/orders', <OrdersPage />, '/orders');
    expect(await screen.findByText('Set after the delivery plan')).toBeInTheDocument();
    expect(screen.getByText('৳5,650.00')).toBeInTheDocument();
    expect(screen.queryByText('Item value:')).toBeNull();
    expect(screen.getAllByRole('link').some((a) => a.getAttribute('href') === '/orders/o2')).toBe(
      true,
    );
  });

  it('shows an empty state and an error state with retry', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 't',
      user: { id: '1', role: ROLES.BUYER },
    });
    server.use(http.get('*/api/v1/orders', () => ok(page([]))));
    const { unmount } = renderAt('/orders?status=cancelled', <OrdersPage />, '/orders');
    expect(await screen.findByText('No orders with this status')).toBeInTheDocument();
    unmount();
    queryClient.clear();
    server.use(http.get('*/api/v1/orders', () => fail(500, 'SERVER_ERROR', 'boom')));
    renderAt('/orders', <OrdersPage />, '/orders');
    expect(
      await screen.findByRole('button', { name: 'Try again' }, { timeout: 5000 }),
    ).toBeInTheDocument();
  }, 10000);
});

describe('new order form', () => {
  const draft = {
    conversation_id: 'c1',
    offer_id: null,
    listing_id: 'l1',
    crop_name_bn: 'আলু',
    crop_name_en: 'Potato',
    unit_id: 1,
    unit_code: 'kg',
    unit_name_bn: 'কেজি',
    unit_name_en: 'kg',
    asking_price: '45.00',
    available_quantity: '500.000',
    min_purchase_quantity: '10.000',
    availability_date: '2026-01-01',
    offer: null,
    quantity: null,
    proposed_price: null,
  };
  const address = {
    id: 'a1',
    label: 'Home',
    purpose: 'delivery',
    is_default: true,
    district_name_bn: 'ঢাকা',
    district_name_en: 'Dhaka',
    upazila_name_bn: 'সাভার',
    upazila_name_en: 'Savar',
  };
  const policies = ['cancellation', 'adjustment', 'settlement'].map((kind) => ({
    id: kind,
    kind,
    version: 1,
  }));

  function backend({ policyItems = policies, create } = {}) {
    server.use(
      http.get('*/api/v1/conversations/c1/order-draft', () => ok(draft)),
      http.get('*/api/v1/users/me/addresses', () =>
        ok(page([address, { ...address, id: 'a2', purpose: 'pickup', is_default: false }])),
      ),
      http.get('*/api/v1/listings/l1/delivery-check', () =>
        ok({
          supported: true,
          reasons: [],
          delivery_fee_guide: '60.00',
          origin: {},
          destination: {},
        }),
      ),
      http.get('*/api/v1/policies', () => ok({ items: policyItems })),
      http.post('*/api/v1/orders', create ?? (() => ok({ id: 'o9', order_number: 'HX-9' }, 201))),
    );
  }

  function login() {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 't',
      user: { id: '1', role: ROLES.BUYER },
    });
  }

  it('sends the chat order with the typed terms and goes to the new order', async () => {
    login();
    let body;
    backend({
      create: async ({ request }) => {
        body = await request.json();
        return ok({ id: 'o9', order_number: 'HX-9' }, 201);
      },
    });
    renderAt('/orders/new?conversation=c1', <NewOrderPage />, '/orders/new');
    const quantity = await screen.findByLabelText('Quantity (কেজি)'.replace('কেজি', 'kg'));
    // The price starts at the asking price.
    expect(screen.getByLabelText('Your price per kg (৳)')).toHaveValue('45.00');
    // Only the delivery address is offered, and the form says the total comes later.
    expect(
      screen.getByText(
        'Total is calculated after you send. The farmer answers first, then you see the amount to pay.',
      ),
    ).toBeInTheDocument();
    await userEvent.type(quantity, '25');
    fireEvent.change(screen.getByLabelText('Delivery date'), { target: { value: '2099-01-15' } });
    await userEvent.type(screen.getByLabelText('Note for the farmer (optional)'), 'Morning please');
    await userEvent.click(screen.getByRole('button', { name: 'Send order' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/orders\/o9$/));
    expect(body).toEqual({
      listing_id: 'l1',
      quantity: '25',
      proposed_price: '45.00',
      address_id: 'a1',
      requested_delivery_date: '2099-01-15',
      note: 'Morning please',
      conversation_id: 'c1',
    });
  });

  it('does not send a quantity below the listing minimum', async () => {
    login();
    let posted = false;
    backend({
      create: () => {
        posted = true;
        return ok({ id: 'o9', order_number: 'HX-9' }, 201);
      },
    });
    renderAt('/orders/new?conversation=c1', <NewOrderPage />, '/orders/new');
    await userEvent.type(await screen.findByLabelText('Quantity (kg)'), '5');
    fireEvent.change(screen.getByLabelText('Delivery date'), { target: { value: '2099-01-15' } });
    await userEvent.click(screen.getByRole('button', { name: 'Send order' }));
    expect(await screen.findByText('This is below the minimum order')).toBeInTheDocument();
    expect(posted).toBe(false);
  });

  it('shows "Ordering opens soon" when the policies are not published', async () => {
    login();
    backend({ policyItems: [] });
    renderAt('/orders/new?conversation=c1', <NewOrderPage />, '/orders/new');
    expect(await screen.findByText('Ordering opens soon')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send order' })).toBeNull();
  });

  it('shows "Ordering opens soon" when the server answers POLICIES_NOT_PUBLISHED', async () => {
    login();
    backend({
      create: () =>
        fail(409, 'POLICIES_NOT_PUBLISHED', 'Orders open once the order policies are published'),
    });
    renderAt('/orders/new?conversation=c1', <NewOrderPage />, '/orders/new');
    await userEvent.type(await screen.findByLabelText('Quantity (kg)'), '25');
    fireEvent.change(screen.getByLabelText('Delivery date'), { target: { value: '2099-01-15' } });
    await userEvent.click(screen.getByRole('button', { name: 'Send order' }));
    expect(await screen.findByText('Ordering opens soon')).toBeInTheDocument();
  });

  it('says clearly when the route is not supported', async () => {
    login();
    backend({
      create: () =>
        fail(422, 'ROUTE_NOT_SUPPORTED', 'Delivery is not offered for this route', [
          { field: 'address_id', message: 'There is no delivery route between these districts' },
        ]),
    });
    renderAt('/orders/new?conversation=c1', <NewOrderPage />, '/orders/new');
    await userEvent.type(await screen.findByLabelText('Quantity (kg)'), '25');
    fireEvent.change(screen.getByLabelText('Delivery date'), { target: { value: '2099-01-15' } });
    await userEvent.click(screen.getByRole('button', { name: 'Send order' }));
    expect(
      await screen.findByText(
        'We cannot deliver this crop to the chosen address. See the reasons above or choose another address.',
      ),
    ).toBeInTheDocument();
  });

  it('blocks the order when the delivery check says the address is not served', async () => {
    login();
    backend();
    server.use(
      http.get('*/api/v1/listings/l1/delivery-check', () =>
        ok({
          supported: false,
          reasons: ['ROUTE_NOT_SUPPORTED'],
          delivery_fee_guide: null,
          origin: {},
          destination: {},
        }),
      ),
    );
    renderAt('/orders/new?conversation=c1', <NewOrderPage />, '/orders/new');
    expect(await screen.findByText('Not delivered here yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send order' })).toBeDisabled();
  });

  it('asks for a listing, a chat or an offer first', async () => {
    login();
    server.use(
      http.get('*/api/v1/users/me/addresses', () => ok(page([]))),
      http.get('*/api/v1/policies', () => ok({ items: policies })),
    );
    renderAt('/orders/new', <NewOrderPage />, '/orders/new');
    expect(await screen.findByText('Choose a crop first')).toBeInTheDocument();
  });
});
