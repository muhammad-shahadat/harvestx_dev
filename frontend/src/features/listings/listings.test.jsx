import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import i18n from '@/i18n';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import { useAuthStore } from '@/stores/authStore';
import { ROLES } from '@/lib/constants';
import FarmerListingsPage from '@/features/listings/pages/FarmerListingsPage';
import FarmerListingDetailPage from '@/features/listings/pages/FarmerListingDetailPage';
import { tabCount } from '@/features/listings/listingTabs';

const ok = (payload) => HttpResponse.json({ success: true, message: 'ok', payload });

const row = (id, status, crop) => ({
  id,
  status,
  crop_id: '1',
  crop_name_bn: crop,
  crop_name_en: crop,
  variety: null,
  revision_status: 'approved',
  unit_id: '1',
  unit_code: 'kg',
  available_quantity: '120.000',
  min_purchase_quantity: '5.000',
  availability_date: null,
  asking_price: '45.00',
  farmer_grade: null,
  out_of_stock: false,
});

const revision = (status) => ({
  id: 'r1',
  revision_no: 1,
  status,
  crop_id: '1',
  crop_name_bn: 'Potato',
  crop_name_en: 'Potato',
  variety: null,
  description: null,
  district_id: '1',
  district_name_bn: 'Dhaka',
  district_name_en: 'Dhaka',
  upazila_id: '2',
  upazila_name_bn: 'Savar',
  upazila_name_en: 'Savar',
  pickup_area: null,
  submitted_at: null,
  reviewed_at: null,
  review_reason: null,
  ai_check_summary: null,
  packaging: [],
  photos: [],
});

const detail = (status) => ({
  id: 'l1',
  status,
  unit_id: '1',
  unit_code: 'kg',
  unit_name_bn: 'kg',
  unit_name_en: 'kg',
  available_quantity: '120.000',
  min_purchase_quantity: '5.000',
  availability_date: null,
  asking_price: '45.00',
  farmer_grade: null,
  out_of_stock: false,
  admin_note: null,
  live_revision_id: 'r1',
  pending_revision_id: null,
  published_at: null,
  live_revision: revision('approved'),
  latest_revision: null,
});

function renderAt(path) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/farmer/listings" element={<FarmerListingsPage />} />
          <Route path="/farmer/listings/:id" element={<FarmerListingDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function mockBackend(extra = []) {
  server.use(
    http.get('*/api/v1/units', () => ok({ items: [{ id: '1', code: 'kg', name_bn: 'kg', name_en: 'kg' }] })),
    http.get('*/api/v1/listings/l1/stock-movements', () => ok({ items: [], next_cursor: null })),
    ...extra,
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '9', role: ROLES.FARMER } });
});

vi.setConfig({ testTimeout: 20_000 });

describe('tabCount', () => {
  it('adds every status for "all" and reads one status for a tab', () => {
    const counts = { live: 3, draft: 2, rejected: 1 };
    expect(tabCount('all', counts)).toBe(6);
    expect(tabCount('live', counts)).toBe(3);
    expect(tabCount('paused', counts)).toBe(0);
    expect(tabCount('all', undefined)).toBeNull();
  });
});

describe('farmer listings list', () => {
  it('filters the loaded cards by status tab and shows the dashboard count', async () => {
    mockBackend([
      http.get('*/api/v1/farmers/me/listings', () =>
        ok({
          items: [row('a', 'live', 'Potato'), row('b', 'paused', 'Onion')],
          pagination: { page: 1, limit: 20, total: 2, total_pages: 1 },
        }),
      ),
      http.get('*/api/v1/dashboards/farmer', () => ok({ listings: { counts: { live: 7, paused: 1 }, items: [] } })),
    ]);
    const user = userEvent.setup();
    renderAt('/farmer/listings');

    await screen.findByText('Potato');
    expect(screen.getByText('Onion')).toBeInTheDocument();

    const pausedTab = await screen.findByRole('tab', { name: /Paused/ });
    expect(pausedTab).toHaveTextContent('(1)');
    expect(screen.getByRole('tab', { name: /^Live/ })).toHaveTextContent('(7)');

    await user.click(pausedTab);
    expect(screen.queryByText('Potato')).not.toBeInTheDocument();
    expect(screen.getByText('Onion')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /Drafts/ }));
    expect(await screen.findByText('None on this page')).toBeInTheDocument();
  });

  it('points to the other pages when a filtered page is empty and there are more pages', async () => {
    mockBackend([
      http.get('*/api/v1/farmers/me/listings', () =>
        ok({ items: [row('a', 'live', 'Potato')], pagination: { page: 1, limit: 20, total: 40, total_pages: 2 } }),
      ),
      http.get('*/api/v1/dashboards/farmer', () => ok({ listings: { counts: { live: 1, archived: 39 }, items: [] } })),
    ]);
    const user = userEvent.setup();
    renderAt('/farmer/listings');
    await screen.findByText('Potato');
    await user.click(screen.getByRole('tab', { name: /Archived/ }));
    expect(await screen.findByText(/Look at the other pages/)).toBeInTheDocument();
  });
});

describe('farmer listing detail', () => {
  const withListing = (status) => http.get('*/api/v1/farmers/me/listings/l1', () => ok(detail(status)));

  it('offers pause and archive on a live listing, resume and archive on a paused one, archive only when draft', async () => {
    for (const [status, shown, hidden] of [
      ['live', ['Pause', 'Archive'], ['Resume']],
      ['paused', ['Resume', 'Archive'], ['Pause']],
      ['draft', ['Archive'], ['Pause', 'Resume']],
      ['archived', [], ['Pause', 'Resume', 'Archive', 'Adjust stock']],
    ]) {
      queryClient.clear();
      mockBackend([withListing(status)]);
      const { unmount } = renderAt('/farmer/listings/l1');
      await screen.findByRole('heading', { name: 'Potato' });
      for (const name of shown) expect(screen.getByRole('button', { name: new RegExp(`^${name}$`) })).toBeInTheDocument();
      for (const name of hidden) expect(screen.queryByRole('button', { name: new RegExp(`^${name}$`) })).not.toBeInTheDocument();
      unmount();
    }
  });

  it('links Edit to the edit page', async () => {
    mockBackend([withListing('live')]);
    renderAt('/farmer/listings/l1');
    await screen.findByRole('heading', { name: 'Potato' });
    expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute('href', '/farmer/listings/l1/edit');
  });

  it('sends a signed string delta and a reason for a stock removal', async () => {
    let body;
    mockBackend([
      withListing('live'),
      http.post('*/api/v1/listings/l1/stock-adjustments', async ({ request }) => {
        body = await request.json();
        return ok({ movement: { id: '1' }, available_quantity: '115.000', out_of_stock: false });
      }),
    ]);
    const user = userEvent.setup();
    renderAt('/farmer/listings/l1');
    await screen.findByRole('heading', { name: 'Potato' });

    await user.click(screen.getByRole('button', { name: 'Adjust stock' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: 'Remove' }));
    await user.click(within(dialog).getByLabelText(/^Amount/));
    await user.paste('5');
    await user.click(within(dialog).getByLabelText('Reason'));
    await user.paste('Spoiled');
    await user.click(within(dialog).getByRole('button', { name: 'Save stock' }));

    await waitFor(() => expect(body).toEqual({ delta: '-5', reason: 'Spoiled' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('does not send a stock change without an amount and a reason', async () => {
    let called = false;
    mockBackend([
      withListing('live'),
      http.post('*/api/v1/listings/l1/stock-adjustments', () => {
        called = true;
        return ok({});
      }),
    ]);
    const user = userEvent.setup();
    renderAt('/farmer/listings/l1');
    await screen.findByRole('heading', { name: 'Potato' });
    await user.click(screen.getByRole('button', { name: 'Adjust stock' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Save stock' }));
    expect((await within(dialog).findAllByText('Fill in this field')).length).toBe(2);
    expect(called).toBe(false);
  });
});
