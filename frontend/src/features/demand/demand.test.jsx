import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import i18n from '@/i18n';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import { useAuthStore } from '@/stores/authStore';
import { ROLES } from '@/lib/constants';
import DemandBoardDetailPage from '@/features/demand/pages/DemandBoardDetailPage';
import DemandRequestDetailPage from '@/features/demand/pages/DemandRequestDetailPage';
import BuyerHomePage from '@/features/dashboards/pages/BuyerHomePage';
import { buyerCards, inDeliveryCount } from '@/features/dashboards/buyerDashboard';

const ok = (payload, status = 200) => HttpResponse.json({ success: true, message: 'ok', payload }, { status });
const fail = (status, code, message) => HttpResponse.json({ success: false, code, message, errors: [] }, { status });

const request = {
  id: 'd1',
  crop_id: 3,
  crop_name_bn: 'ধান',
  crop_name_en: 'Rice',
  quantity: '120.000',
  unit_id: 1,
  unit_code: 'kg',
  unit_name_bn: 'কেজি',
  unit_name_en: 'kg',
  district_id: 5,
  district_name_bn: 'ঢাকা',
  district_name_en: 'Dhaka',
  upazila_id: null,
  required_by: '2099-01-01',
  max_price_per_unit: null,
  notes: null,
  status: 'open',
  buyer: { id: 'b1', business_name: 'Fresh Mart', business_type: 'retailer' },
};

const emptyPage = { items: [], pagination: { page: 1, limit: 20, total: 0, total_pages: 0 } };
const paged = (items) => ({ items, pagination: { page: 1, limit: 20, total: items.length, total_pages: 1 } });

function show(path, route, element, role) {
  useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '1', role, full_name: 'Test' } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={route} element={element} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
});

describe('farmer: one live offer per request', () => {
  const handlers = (offers) => [
    http.get('*/api/v1/demand-requests/d1', () => ok(request)),
    http.get('*/api/v1/farmers/me/demand-offers', () => ok(paged(offers))),
    http.get('*/api/v1/farmers/me/listings', () => ok(emptyPage)),
    http.get('*/api/v1/units', () => ok(paged([{ id: 1, code: 'kg', name_bn: 'কেজি', name_en: 'kg', is_active: true }]))),
  ];

  it('shows the offer form when I have no live offer', async () => {
    server.use(...handlers([]));
    show('/farmer/demand-board/d1', '/farmer/demand-board/:id', <DemandBoardDetailPage />, ROLES.FARMER);
    expect(await screen.findByRole('button', { name: 'Send offer' })).toBeInTheDocument();
  });

  it('hides the offer form when I already have a live offer', async () => {
    server.use(...handlers([{ id: 'o1', demand_id: 'd1', status: 'active' }]));
    show('/farmer/demand-board/d1', '/farmer/demand-board/:id', <DemandBoardDetailPage />, ROLES.FARMER);
    expect(await screen.findByText('You already have an offer on this request.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send offer' })).not.toBeInTheDocument();
  });

  it('a withdrawn offer does not hide the form', async () => {
    server.use(...handlers([{ id: 'o1', demand_id: 'd1', status: 'withdrawn' }]));
    show('/farmer/demand-board/d1', '/farmer/demand-board/:id', <DemandBoardDetailPage />, ROLES.FARMER);
    expect(await screen.findByRole('button', { name: 'Send offer' })).toBeInTheDocument();
  });

  it('handles the 409 when a second offer slips through', async () => {
    const user = userEvent.setup();
    server.use(
      ...handlers([]),
      http.post('*/api/v1/demand-requests/d1/offers', () => fail(409, 'OFFER_ALREADY_EXISTS', 'You already have an offer on this request')),
    );
    show('/farmer/demand-board/d1', '/farmer/demand-board/:id', <DemandBoardDetailPage />, ROLES.FARMER);
    await user.type(await screen.findByLabelText('Your price per unit'), '45');
    await user.type(screen.getByLabelText('Available from'), '2099-02-01');
    await user.click(screen.getByRole('button', { name: 'Send offer' }));
    expect(await screen.findAllByText('You already have an offer on this request.')).not.toHaveLength(0);
  });
});

describe('buyer: offers on my request', () => {
  const offer = (over) => ({
    id: 'o1',
    demand_id: 'd1',
    quantity: '100.000',
    unit_code: 'kg',
    unit_name_bn: 'কেজি',
    unit_name_en: 'kg',
    price_per_unit: '45.00',
    available_on: '2099-01-05',
    listing_id: null,
    note: null,
    status: 'active',
    farmer: { id: 'f1', full_name: 'Karim', is_verified_farmer: true },
    listing: null,
    ...over,
  });

  function open(offers) {
    server.use(
      http.get('*/api/v1/demand-requests/d1', () => ok(request)),
      http.get('*/api/v1/demand-requests/d1/offers', () => ok(paged(offers))),
    );
    show('/buyer/demand-requests/d1', '/buyer/demand-requests/:id', <DemandRequestDetailPage />, ROLES.BUYER);
  }

  it('shows "Order" only when the offer has a linked listing', async () => {
    open([offer({ id: 'o1', listing_id: 'l1', listing: { id: 'l1', status: 'live', is_live: true } }), offer({ id: 'o2', farmer: { id: 'f2', full_name: 'Rahim' } })]);
    expect(await screen.findByText('Karim')).toBeInTheDocument();
    const orders = screen.getAllByRole('link', { name: 'Order' });
    expect(orders).toHaveLength(1);
    expect(orders[0]).toHaveAttribute('href', '/orders/new?offer=o1');
    expect(screen.getAllByRole('button', { name: 'Chat' })).toHaveLength(2);
  });

  it('tells the buyer to wait when a locked offer has no listing yet', async () => {
    open([offer({ status: 'locked' })]);
    expect(await screen.findByText('You can order after the farmer links a listing to this offer.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Order' })).not.toBeInTheDocument();
  });

  it('closes the request after the confirm dialog', async () => {
    const user = userEvent.setup();
    let closed = false;
    server.use(
      http.post('*/api/v1/demand-requests/d1/close', () => {
        closed = true;
        return ok({ ...request, status: 'closed' });
      }),
    );
    open([]);
    await user.click(await screen.findByRole('button', { name: 'Close request' }));
    // The page button and the dialog's confirm button share the name; the dialog's is last.
    await user.click(screen.getAllByRole('button', { name: 'Close request' }).at(-1));
    await waitFor(() => expect(closed).toBe(true));
  });
});

describe('buyer home', () => {
  const full = {
    conversations: { total: 2, unread_count: 3, items: [] },
    orders: { counts: { awaiting_payment: 2, completed: 1 }, items: [] },
    payments: { totals: [{ status: 'succeeded', count: 1, total_amount: '1250.50' }], items: [] },
    deliveries: { counts: { in_transit: 1, picked_up: 2, delivered: 4 }, items: [] },
    demand_requests: { counts: { open: 2, closed: 1 }, items: [] },
  };

  it('lists a card for every section the payload has', () => {
    expect(buyerCards(full)).toEqual(['awaitingPayment', 'inDelivery', 'unread', 'demand', 'payments']);
    expect(buyerCards({ orders: { counts: {} } })).toEqual(['awaitingPayment']);
    expect(buyerCards({})).toEqual([]);
  });

  it('counts only shipments on their way as in delivery', () => {
    expect(inDeliveryCount(full.deliveries.counts)).toBe(3);
    expect(inDeliveryCount(undefined)).toBe(0);
  });

  it('shows the cards and the call to action', async () => {
    server.use(http.get('*/api/v1/dashboards/buyer', () => ok(full)));
    show('/buyer', '/buyer', <BuyerHomePage />, ROLES.BUYER);
    expect(await screen.findByText('Orders awaiting payment')).toBeInTheDocument();
    for (const name of ['In delivery', 'Unread messages', 'Open demand requests', 'Payments']) {
      expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    }
    expect(screen.getByText('৳1,250.50')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Post a demand request' })).toHaveAttribute('href', '/buyer/demand-requests/new');
  });
});
