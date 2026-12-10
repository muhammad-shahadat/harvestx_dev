import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import i18n from '@/i18n';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import { useAuthStore } from '@/stores/authStore';
import { ROLES } from '@/lib/constants';
import RetailPrice from '@/components/common/RetailPrice';
import BrowsePage from '@/features/browse/pages/BrowsePage';
import ListingDetailPage from '@/features/browse/pages/ListingDetailPage';
import MarketPrices from '@/features/browse/components/MarketPrices';
import { isValidQuantity } from '@/features/prices/quantity';

// Generous wait so a loaded machine does not make findBy/waitFor give up early.
const slow = { timeout: 8000 };

const ok = (payload) => HttpResponse.json({ success: true, message: 'ok', payload });

function Where() {
  const { pathname, search } = useLocation();
  return (
    <>
      <p data-testid="where">{pathname}</p>
      <p data-testid="search">{search}</p>
    </>
  );
}

function renderAt(path, element, route = path.split('?')[0]) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={route} element={element} />
        </Routes>
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const card = (id, name) => ({
  id,
  crop_id: 1,
  crop_name_bn: name,
  crop_name_en: name,
  variety: null,
  district_name_bn: 'Dhaka',
  district_name_en: 'Dhaka',
  upazila_name_bn: 'Savar',
  upazila_name_en: 'Savar',
  unit_name_bn: 'kg',
  unit_name_en: 'kg',
  available_quantity: '100',
  asking_price: '45.00',
  cover_photo_url: null,
});
const page = (items) => ({ items, pagination: { page: 1, limit: 20, total: items.length, total_pages: 1 } });

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  // jsdom has no matchMedia; report a desktop screen.
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  Element.prototype.scrollIntoView = () => {};
});

describe('/browse filters', () => {
  it('writes the search text to the URL and refetches with it', async () => {
    const seen = [];
    server.use(
      http.get('*/api/v1/districts', () => ok({ items: [] })),
      http.get('*/api/v1/crops', () => ok({ items: [] })),
      http.get('*/api/v1/listings', ({ request }) => {
        const q = new URL(request.url).searchParams.get('q');
        seen.push(q);
        return ok(page([card('l1', q ? 'Potato' : 'Rice')]));
      }),
    );
    renderAt('/browse', <BrowsePage />);
    expect(await screen.findByText('Rice', {}, slow)).toBeInTheDocument();

    await userEvent.click(await screen.findByRole('searchbox', {}, slow));
    await userEvent.paste('pot');
    await waitFor(() => expect(screen.getByTestId('search')).toHaveTextContent('?q=pot'), slow);
    expect(await screen.findByText('Potato', {}, slow)).toBeInTheDocument();
    await waitFor(() => expect(seen).toContain('pot'), slow);
  });

  it('reads filters from the URL and sends them', async () => {
    let query;
    server.use(
      http.get('*/api/v1/districts', () => ok({ items: [] })),
      http.get('*/api/v1/crops', () => ok({ items: [] })),
      http.get('*/api/v1/listings', ({ request }) => {
        query = Object.fromEntries(new URL(request.url).searchParams);
        return ok(page([]));
      }),
    );
    renderAt('/browse?district_id=3&crop_id=7&page=2', <BrowsePage />);
    expect(await screen.findByText('No listings found', {}, slow)).toBeInTheDocument();
    await waitFor(() => expect(query).toMatchObject({ district_id: '3', crop_id: '7', page: '2' }), slow);
  });
});

describe('retail price style', () => {
  it('RetailPrice has the info, dashed look and not the farmer price style', () => {
    renderAt('/x', <RetailPrice value="52" unit="kg" market="Karwan Bazar" date="2026-12-01" />);
    const chip = screen.getByText('Retail price').parentElement;
    expect(chip.className).toContain('border-dashed');
    expect(chip.className).toContain('text-info');
    expect(chip.className).not.toContain('font-semibold');
    expect(chip.className).not.toContain('text-foreground');
  });

  it('the market prices panel renders only retail chips', async () => {
    server.use(
      http.get('*/api/v1/upazilas/5/retail-prices', () =>
        ok({
          price_kind: 'retail',
          items: [
            {
              id: 'p1',
              crop_name_bn: 'Rice',
              crop_name_en: 'Rice',
              market_name_bn: 'Karwan Bazar',
              market_name_en: 'Karwan Bazar',
              price: '52.00',
              unit_name_bn: 'kg',
              unit_name_en: 'kg',
              observed_on: '2026-12-01',
            },
          ],
          pagination: { page: 1, limit: 50, total: 1, total_pages: 1 },
        }),
      ),
    );
    const { container } = renderAt('/x', <MarketPrices upazilaId="5" />);
    expect(await screen.findByText('Retail price', {}, slow)).toBeInTheDocument();
    expect(container.querySelector('.font-semibold.text-foreground')).toBeNull();
  });

  it('shows "No recent price information" when there are none', async () => {
    server.use(
      http.get('*/api/v1/upazilas/5/retail-prices', () => ok({ price_kind: 'retail', items: [], pagination: {} })),
    );
    renderAt('/x', <MarketPrices upazilaId="5" />);
    expect(await screen.findByText('No recent price information', {}, slow)).toBeInTheDocument();
  });
});

describe('/listings/:id', () => {
  const listing = {
    ...card('11111111-1111-1111-1111-111111111111', 'Rice'),
    min_purchase_quantity: '10',
    availability_date: '2026-12-10',
    farmer_grade: 'A',
    description: 'Fresh',
    pickup_area: null,
    packaging: [],
    photos: [],
    farmer: { id: 'f', full_name: 'Karim', verified: true },
    allowed_actions: [],
    apply_hint: 'APPLY_AS_BUYER',
  };

  it('hides the buyer actions from a general user and shows the apply hint', async () => {
    useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '1', role: ROLES.GENERAL_USER } });
    server.use(http.get('*/api/v1/listings/:id', () => ok(listing)));
    renderAt('/listings/abc', <ListingDetailPage />, '/listings/:id');
    expect(await screen.findByText('Karim', {}, slow)).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Apply as a buyer' }, slow)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Order' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Chat with farmer' })).toBeNull();
  });

  it('shows the chat button and an order link to the order form to a buyer', async () => {
    useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '1', role: ROLES.BUYER } });
    server.use(
      http.get('*/api/v1/listings/:id', () => ok({ ...listing, allowed_actions: ['chat', 'order'], apply_hint: null })),
      http.get('*/api/v1/users/me/addresses', () => ok({ items: [], pagination: {} })),
      http.get('*/api/v1/listings/:id/aggregation', () => ok({ applies: false })),
    );
    renderAt('/listings/abc', <ListingDetailPage />, '/listings/:id');
    expect(await screen.findByRole('link', { name: 'Order' }, slow)).toHaveAttribute('href', `/orders/new?listing=${listing.id}`);
    expect(await screen.findByRole('button', { name: 'Chat with farmer' }, slow)).toBeEnabled();
  });

  it('"Chat with farmer" starts the chat for this listing and opens it', async () => {
    useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '1', role: ROLES.BUYER } });
    let body;
    server.use(
      http.get('*/api/v1/listings/:id', () => ok({ ...listing, allowed_actions: ['chat', 'order'], apply_hint: null })),
      http.get('*/api/v1/users/me/addresses', () => ok({ items: [], pagination: {} })),
      http.get('*/api/v1/listings/:id/aggregation', () => ok({ applies: false })),
      http.post('*/api/v1/conversations', async ({ request }) => {
        body = await request.json();
        return ok({ id: 'c9' });
      }),
    );
    renderAt('/listings/abc', <ListingDetailPage />, '/listings/:id');
    await userEvent.click(await screen.findByRole('button', { name: 'Chat with farmer' }, slow));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/chats/c9'), slow);
    expect(body).toEqual({ listing_id: listing.id });
  });
});

describe('quantity input', () => {
  it('accepts the backend limits only', () => {
    expect(isValidQuantity('120')).toBe(true);
    expect(isValidQuantity('0.001')).toBe(true);
    expect(isValidQuantity('0')).toBe(false);
    expect(isValidQuantity('1.2345')).toBe(false);
    expect(isValidQuantity('abc')).toBe(false);
    expect(isValidQuantity('1000001')).toBe(false);
  });
});
