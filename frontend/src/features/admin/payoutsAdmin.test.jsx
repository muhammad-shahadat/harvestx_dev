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
import AdminPayoutMethodsPage from '@/features/admin/pages/AdminPayoutMethodsPage';
import AdminPayoutsPage from '@/features/admin/pages/AdminPayoutsPage';
import AdminReportsExportPage from '@/features/admin/pages/AdminReportsExportPage';
import { payoutActions } from '@/features/admin/payoutSchemas';
import { PREVIEW_ROWS, countByDay, previewOf, rangeProblem } from '@/features/admin/reportRules';

const ok = (payload) => HttpResponse.json({ success: true, message: 'ok', payload });
const paged = (items) => ({ items, pagination: { page: 1, limit: 20, total: items.length, total_pages: 1 } });

vi.setConfig({ testTimeout: 20_000 });

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '9', role: ROLES.ADMIN } });
});

function wrap(ui, path = '/') {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const method = {
  id: 'm1',
  farmer_id: 'f1',
  kind: 'mfs',
  provider: 'bKash',
  account_name: 'Karim Mia',
  account_last4: '6789',
  branch: null,
  routing_number: null,
  status: 'pending_verification',
  created_at: '2026-12-08T06:00:00Z',
  farmer_name: 'Karim',
  farmer_account_status: 'active',
};

describe('payout action rules', () => {
  it('offers buttons by status', () => {
    expect(payoutActions('pending')).toEqual(['start', 'fail']);
    expect(payoutActions('processing')).toEqual(['paid', 'fail']);
    expect(payoutActions('paid')).toEqual(['reverse']);
    expect(payoutActions('failed')).toEqual(['retry']);
    expect(payoutActions('reversed')).toEqual(['retry']);
    expect(payoutActions('unknown')).toEqual([]);
  });
});

describe('report rules', () => {
  it('caps the preview at 200 rows and keeps the total', () => {
    const items = Array.from({ length: 1234 }, (_, i) => ({ id: i }));
    const preview = previewOf(items);
    expect(preview.rows).toHaveLength(PREVIEW_ROWS);
    expect(preview.total).toBe(1234);
    expect(preview.capped).toBe(true);
    expect(previewOf(items.slice(0, 5)).capped).toBe(false);
  });

  it('checks the period like the server', () => {
    expect(rangeProblem('2026-01-01', '2026-01-01')).toBe('');
    expect(rangeProblem('2026-01-01', '2026-12-31')).toBe('');
    expect(rangeProblem('2026-01-01', '2027-01-02')).not.toBe('');
    expect(rangeProblem('2026-02-01', '2026-01-01')).not.toBe('');
    expect(rangeProblem('', '2026-01-01')).not.toBe('');
  });

  it('counts rows per Dhaka day', () => {
    const rows = [{ created_at: '2026-12-01T20:00:00Z' }, { created_at: '2026-12-02T01:00:00Z' }, { created_at: '2026-12-05T01:00:00Z' }];
    // 20:00 UTC on the 1st is already the 2nd in Dhaka.
    expect(countByDay(rows, 'created_at')).toEqual([
      { day: '2026-12-02', count: 2 },
      { day: '2026-12-05', count: 1 },
    ]);
  });
});

describe('payout methods: full account number', () => {
  it('shows the number only inside the dialog and clears it when closed', async () => {
    let asked = null;
    server.use(
      http.get('*/api/v1/admin/payout-methods', () => ok(paged([method]))),
      http.post('*/api/v1/admin/payout-methods/m1/account-number-accesses', async ({ request }) => {
        asked = await request.json();
        return HttpResponse.json({ success: true, message: 'ok', payload: { ...method, account_number: '01712345678' } }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    wrap(<AdminPayoutMethodsPage />);

    expect(await screen.findByText('Ending 6789')).toBeInTheDocument();
    expect(screen.queryByText('01712345678')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show full number' }));
    // A reason is required before the number is asked for.
    await user.click(screen.getByRole('button', { name: 'Show number' }));
    expect(asked).toBeNull();
    await user.type(screen.getByLabelText('Why do you need it?'), 'Sending the transfer');
    await user.click(screen.getByRole('button', { name: 'Show number' }));

    expect(await screen.findByTestId('revealed-number')).toHaveTextContent('01712345678');
    expect(asked).toEqual({ reason: 'Sending the transfer' });

    await user.click(screen.getAllByRole('button', { name: 'Close' })[0]);
    await waitFor(() => expect(screen.queryByTestId('revealed-number')).not.toBeInTheDocument());
    expect(document.body).not.toHaveTextContent('01712345678');
    // React Query keeps nothing of the answer.
    expect(JSON.stringify(queryClient.getQueryCache().getAll().map((q) => q.state.data))).not.toContain('01712345678');
    expect(queryClient.getMutationCache().getAll().every((m) => m.state.data === undefined || m.state.data === null || !JSON.stringify(m.state.data).includes('01712345678'))).toBe(true);

    // Opening it again starts from the reason step, not the old number.
    await user.click(screen.getByRole('button', { name: 'Show full number' }));
    expect(screen.queryByTestId('revealed-number')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Why do you need it?')).toBeInTheDocument();
  });
});

describe('payouts page', () => {
  const base = { order_id: 'o1', currency: 'BDT', channel: 'mfs', attempt_no: 1, reference: null, paid_on: null, reason: null, created_at: '2026-12-08T06:00:00Z' };
  const payouts = ['pending', 'processing', 'paid', 'failed', 'reversed'].map((status, i) => ({ ...base, id: `p${i}`, status, amount: `${100 + i}.00` }));

  it('shows the buttons its status allows', async () => {
    server.use(http.get('*/api/v1/admin/payouts', () => ok(paged(payouts))));
    wrap(<AdminPayoutsPage />);
    const cards = await screen.findAllByRole('listitem');
    const names = (card) => within(card).queryAllByRole('button').map((b) => b.textContent);
    expect(names(cards[0])).toEqual(['Start sending', 'Mark as failed']);
    expect(names(cards[1])).toEqual(['Mark as paid', 'Mark as failed']);
    expect(names(cards[2])).toEqual(['Reverse']);
    expect(names(cards[3])).toEqual(['Retry']);
    expect(names(cards[4])).toEqual(['Retry']);
  });

  it('marks a processing payout paid with a reference and date', async () => {
    let sent = null;
    server.use(
      http.get('*/api/v1/admin/payouts', () => ok(paged([payouts[1]]))),
      http.post('*/api/v1/admin/payouts/p1/mark-paid', async ({ request }) => {
        sent = await request.json();
        return ok({ ...payouts[1], status: 'paid' });
      }),
    );
    const user = userEvent.setup();
    wrap(<AdminPayoutsPage />);
    await user.click(await screen.findByRole('button', { name: 'Mark as paid' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Mark as paid' }));
    expect(sent).toBeNull();
    await user.type(screen.getByLabelText('Transfer reference'), 'TX-1');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Mark as paid' }));
    await waitFor(() => expect(sent).toMatchObject({ reference: 'TX-1' }));
    expect(sent.paid_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('reports export', () => {
  const rowsOf = (n) => Array.from({ length: n }, (_, i) => ({ order_id: `o${i}`, created_at: '2026-12-01T06:00:00Z', total_payable: '10.00' }));

  it('shows only the first 200 rows and says how many there are', async () => {
    server.use(http.get('*/api/v1/admin/reports-export/orders', () => ok({ from: '2026-12-01', to: '2026-12-08', items: rowsOf(1234) })));
    const user = userEvent.setup();
    wrap(<AdminReportsExportPage />);
    await user.click(screen.getByRole('button', { name: 'Show report' }));
    expect(await screen.findByTestId('report-count')).toHaveTextContent('first 200 of 1234');
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(PREVIEW_ROWS + 1);
  });

  it('asks for a shorter range on REPORT_TOO_LARGE', async () => {
    server.use(
      http.get('*/api/v1/admin/reports-export/orders', () =>
        HttpResponse.json({ success: false, code: 'REPORT_TOO_LARGE', message: 'too large', errors: [] }, { status: 422 }),
      ),
    );
    const user = userEvent.setup();
    wrap(<AdminReportsExportPage />);
    await user.click(screen.getByRole('button', { name: 'Show report' }));
    expect(await screen.findByText('This period has too many rows. Choose a shorter period.')).toBeInTheDocument();
  });

  it('downloads the CSV with the chosen range and format', async () => {
    let url = null;
    server.use(
      http.get('*/api/v1/admin/reports-export/orders', ({ request }) => {
        url = new URL(request.url);
        return new HttpResponse('refund_id\r\n', { headers: { 'Content-Type': 'text/csv' } });
      }),
    );
    const created = [];
    URL.createObjectURL = vi.fn((blob) => {
      created.push(blob);
      return 'blob:csv';
    });
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const user = userEvent.setup();
    wrap(<AdminReportsExportPage />);
    const from = screen.getByLabelText('From');
    const to = screen.getByLabelText('To');
    await user.clear(from);
    await user.type(from, '2026-11-01');
    await user.clear(to);
    await user.type(to, '2026-11-30');
    await user.click(screen.getByRole('button', { name: 'Download CSV' }));

    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(url.searchParams.get('format')).toBe('csv');
    expect(url.searchParams.get('from')).toBe('2026-11-01');
    expect(url.searchParams.get('to')).toBe('2026-11-30');
    expect(created).toHaveLength(1);
    click.mockRestore();
  });
});
