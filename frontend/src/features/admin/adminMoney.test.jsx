import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import i18n from '@/i18n';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import { useAuthStore } from '@/stores/authStore';
import { ROLES } from '@/lib/constants';
import AdminCancellationRequestsPage from '@/features/admin/pages/AdminCancellationRequestsPage';
import AdminOrdersPage from '@/features/admin/pages/AdminOrdersPage';
import AdminRefundsPage from '@/features/admin/pages/AdminRefundsPage';

const ok = (payload) => HttpResponse.json({ success: true, message: 'ok', payload });
const paged = (items) => ({ items, pagination: { page: 1, limit: 20, total: items.length, total_pages: 1 } });

vi.setConfig({ testTimeout: 20_000 });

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
  useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '9', role: ROLES.ADMIN } });
  server.use(
    http.get('*/api/v1/users/me', () => ok({ id: '9', role: ROLES.ADMIN, permissions: ['refunds', 'user_management'] })),
  );
});

function wrap(ui, path = '/') {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const order = {
  id: 'o1',
  order_number: 'HX-2026-0001',
  buyer_name: 'Rahim',
  buyer_business_name: null,
  buyer_account_status: 'active',
  farmer_name: 'Karim',
  farmer_account_status: 'suspended',
  order_status: 'confirmed',
  payment_status: 'paid',
  subtotal: '1000.00',
  total_payable: '1100.00',
  created_at: '2026-12-08T06:00:00Z',
};

describe('admin orders', () => {
  it('sends the order number exactly as typed, under order_number', async () => {
    const seen = [];
    server.use(
      http.get('*/api/v1/admin/orders', ({ request }) => {
        seen.push(new URL(request.url).searchParams);
        return ok(paged([order]));
      }),
    );
    wrap(<AdminOrdersPage />, '/admin/orders');
    expect(await screen.findByText('HX-2026-0001')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('searchbox'), 'HX-2026-0001');
    await waitFor(() => expect(seen.some((p) => p.get('order_number') === 'HX-2026-0001')).toBe(true));
    const last = seen.at(-1);
    expect(last.get('order_number')).toBe('HX-2026-0001');
    expect(last.has('search')).toBe(false);
    expect(last.has('status')).toBe(false);
  });

  it('filters by the status under order_status', async () => {
    const seen = [];
    server.use(
      http.get('*/api/v1/admin/orders', ({ request }) => {
        seen.push(new URL(request.url).searchParams);
        return ok(paged([order]));
      }),
    );
    wrap(<AdminOrdersPage />, '/admin/orders?order_status=cancelled&payment_status=refunded');
    await screen.findByText('HX-2026-0001');
    expect(seen[0].get('order_status')).toBe('cancelled');
    expect(seen[0].get('payment_status')).toBe('refunded');
  });
});

const refund = (over = {}) => ({
  id: 'r1',
  order_id: 'o1',
  order_number: 'HX-2026-0001',
  payment_amount: '1100.00',
  amount: '250.00',
  category: 'shortage',
  reason: 'Short by 5 kg',
  affects_product_value: true,
  status: 'approved',
  created_at: '2026-12-08T06:00:00Z',
  ...over,
});

describe('admin refunds', () => {
  it('the process dialog shows the amount, and an error is not retried', async () => {
    let calls = 0;
    server.use(
      http.get('*/api/v1/admin/refunds', () => ok(paged([refund()]))),
      http.post('*/api/v1/admin/refunds/r1/process', () => {
        calls += 1;
        return HttpResponse.json({ success: false, code: 'SERVER_ERROR', message: 'boom', errors: [] }, { status: 500 });
      }),
    );
    wrap(<AdminRefundsPage />, '/admin/refunds');
    await userEvent.click(await screen.findByRole('button', { name: 'Process refund' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('৳250.00')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Process refund' }));
    expect(await screen.findByText('We did not get the answer')).toBeInTheDocument();
    // Give a retry the time it would need, then count: the client sent it once.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(calls).toBe(1);
  });

  it('shows what the server answered when the refund is processed', async () => {
    server.use(
      http.get('*/api/v1/admin/refunds', () => ok(paged([refund()]))),
      http.post('*/api/v1/admin/refunds/r1/process', () => ok({ outcome: 'processed', refund: refund({ status: 'processed' }) })),
    );
    wrap(<AdminRefundsPage />, '/admin/refunds');
    await userEvent.click(await screen.findByRole('button', { name: 'Process refund' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Process refund' }));
    expect(await screen.findByText('Refund sent')).toBeInTheDocument();
  });

  it('the approve dialog shows the amount', async () => {
    server.use(http.get('*/api/v1/admin/refunds', () => ok(paged([refund({ status: 'requested' })]))));
    wrap(<AdminRefundsPage />, '/admin/refunds');
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('৳250.00')).toBeInTheDocument();
  });
});

describe('cancellation requests', () => {
  it('approves with the amount typed, after showing what was paid', async () => {
    let body = null;
    server.use(
      http.get('*/api/v1/admin/cancellation-requests', () =>
        ok(
          paged([
            {
              id: 'c1',
              order_id: 'o1',
              order_number: 'HX-2026-0001',
              requested_by_role: 'buyer',
              reason: 'Changed my mind',
              status: 'pending',
              order_status: 'cancellation_requested',
              payment_status: 'paid',
              paid_total: '1100.00',
              total_payable: '1100.00',
              created_at: '2026-12-08T06:00:00Z',
            },
          ]),
        ),
      ),
      http.post('*/api/v1/admin/cancellation-requests/c1/approve', async ({ request }) => {
        body = await request.json();
        return ok({});
      }),
    );
    wrap(<AdminCancellationRequestsPage />, '/admin/cancellation-requests');
    await userEvent.click(await screen.findByRole('button', { name: 'Approve and cancel' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('৳1,100.00')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/Refund amount/), '500.50');
    expect(within(dialog).getByText('৳500.50')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Note'), 'Agreed with the buyer');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve cancellation' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toEqual({ refund_amount: '500.50', affects_product_value: true, note: 'Agreed with the buyer' });
  });
});
