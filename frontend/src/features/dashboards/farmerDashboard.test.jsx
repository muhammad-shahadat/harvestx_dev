import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import i18n from '@/i18n';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import { useAuthStore } from '@/stores/authStore';
import { ROLES } from '@/lib/constants';
import { countRows, farmerCards, payoutRows } from '@/features/dashboards/farmerDashboard';
import FarmerHomePage from '@/features/dashboards/pages/FarmerHomePage';

const full = {
  listings: { counts: { live: 3, draft: 1 }, items: [] },
  inquiries: { total: 2, unread_count: 4, items: [] },
  orders: { counts: { requested: 2 }, items: [] },
  payouts: { totals: [{ status: 'paid', count: 1, total_amount: '1250.50' }], items: [] },
  demand_offers: { counts: { open: 1 }, items: [] },
};

describe('farmerCards', () => {
  it('lists a card for every section the payload has', () => {
    expect(farmerCards(full)).toEqual(['requested', 'live', 'unread', 'payouts', 'offers']);
  });
  it('leaves out the sections that are missing', () => {
    expect(farmerCards({ orders: { counts: {} }, payouts: { totals: [] } })).toEqual(['requested', 'payouts']);
    expect(farmerCards({})).toEqual([]);
  });
});

describe('chart rows', () => {
  it('drops empty statuses and sorts by size', () => {
    expect(countRows({ a: 1, b: 3, c: 0 })).toEqual([{ status: 'b', count: 3 }, { status: 'a', count: 1 }]);
  });
  it('keeps the server text next to the drawn number', () => {
    expect(payoutRows(full.payouts.totals)).toEqual([{ status: 'paid', amount: 1250.5, text: '1250.50' }]);
  });
});

function renderHome(payload) {
  useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '1', role: ROLES.FARMER, full_name: 'Karim' } });
  server.use(http.get('*/api/v1/dashboards/farmer', () => HttpResponse.json({ success: true, message: 'ok', payload })));
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <FarmerHomePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
});

describe('/farmer', () => {
  it('shows every card the payload supports', async () => {
    renderHome(full);
    expect(await screen.findByText('New order requests')).toBeInTheDocument();
    for (const name of ['Live listings', 'Unread messages', 'Payouts', 'Demand offers']) {
      expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    }
    expect(screen.getByText('৳1,250.50')).toBeInTheDocument();
  });

  it('draws only the cards the payload has', async () => {
    renderHome({ orders: { counts: { requested: 2 }, items: [] } });
    expect(await screen.findByText('New order requests')).toBeInTheDocument();
    expect(screen.queryByText('Live listings')).not.toBeInTheDocument();
    expect(screen.queryByText('Unread messages')).not.toBeInTheDocument();
    expect(screen.queryByText('Demand offers')).not.toBeInTheDocument();
  });
});
