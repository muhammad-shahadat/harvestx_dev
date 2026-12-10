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
import { PERMISSIONS, ROLES } from '@/lib/constants';
import { visibleStaffNav } from '@/lib/navigation';
import AdminApplicationDetailPage from '@/features/admin/pages/AdminApplicationDetailPage';

const application = {
  id: 'app-1',
  kind: 'farmer',
  status: 'pending',
  submitted_at: '2026-12-01T05:00:00.000Z',
  decided_at: null,
  decision_reason: null,
  user_id: 'u1',
  applicant_name: 'Karim Mia',
  applicant_email: 'karim@example.com',
  mobile_number: '01712345678',
  details: { full_name: 'Karim Mia', district_id: 1, upazila_id: 2, farm_address: 'Char area', farmer_card_last4: '1234' },
  documents: [{ attachment_id: 'att-1', doc_type: 'farmer_card_front', mime_type: 'image/jpeg', byte_size: 20480, created_at: '2026-12-01T05:00:00.000Z' }],
};

const ok = (payload) => HttpResponse.json({ success: true, message: 'ok', payload });

function renderDetail() {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/admin/applications/app-1']}>
        <Routes>
          <Route path="/admin/applications/:id" element={<AdminApplicationDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function useBackend(extra = []) {
  server.use(
    http.get('*/api/v1/admin/applications/app-1', () => ok(application)),
    http.get('*/api/v1/districts', () => ok({ items: [] })),
    http.get('*/api/v1/districts/1/upazilas', () => ok({ items: [] })),
    ...extra,
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '9', role: ROLES.ADMIN } });
});

vi.setConfig({ testTimeout: 20_000 });

describe('admin application decision', () => {
  it('needs a reason to reject or to ask for a correction', async () => {
    useBackend();
    const user = userEvent.setup();
    renderDetail();
    await screen.findByText('Karim Mia', { selector: 'h1' });

    for (const [opener, confirm] of [
      [/^Reject$/, /^Reject$/],
      [/Ask for a correction/, /Ask for a correction/],
    ]) {
      await user.click(screen.getAllByRole('button', { name: opener })[0]);
      const dialog = await screen.findByRole('dialog');
      const confirmButton = () => within(dialog).getByRole('button', { name: confirm });
      expect(confirmButton()).toBeDisabled();
      await user.click(within(dialog).getByRole('textbox'));
      await user.paste('Photo is blurry');
      expect(confirmButton()).toBeEnabled();
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    }
  });

  it('sends the reason, and disables the buttons while the decision is pending', async () => {
    let body;
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    useBackend([
      http.post('*/api/v1/admin/applications/app-1/reject', async ({ request }) => {
        body = await request.json();
        await gate;
        return ok({ ...application, status: 'rejected' });
      }),
    ]);
    const user = userEvent.setup();
    renderDetail();
    await screen.findByText('Karim Mia', { selector: 'h1' });

    await user.click(screen.getAllByRole('button', { name: /^Reject$/ })[0]);
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('textbox'));
      await user.paste('Card is not valid');
    await user.click(within(dialog).getByRole('button', { name: /^Reject$/ }));

    await waitFor(() => expect(body).toEqual({ reason: 'Card is not valid' }));
    // Pending: the dialog button and the page buttons are disabled.
    await waitFor(() => expect(within(dialog).getByRole('button', { name: /^Reject$/ })).toBeDisabled());
    for (const name of [/^Approve$/, /Ask for a correction/, /^Reject$/]) {
      for (const button of screen.getAllByRole('button', { name, hidden: true })) expect(button).toBeDisabled();
    }
    release();
  });

  it('asks before approving and sends no body', async () => {
    let called = false;
    useBackend([
      http.post('*/api/v1/admin/applications/app-1/approve', () => {
        called = true;
        return ok({ ...application, status: 'approved' });
      }),
    ]);
    const user = userEvent.setup();
    renderDetail();
    await screen.findByText('Karim Mia', { selector: 'h1' });
    await user.click(screen.getAllByRole('button', { name: /^Approve$/ })[0]);
    expect(called).toBe(false);
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /^Approve$/ }));
    await waitFor(() => expect(called).toBe(true));
  });
});

describe('application documents', () => {
  it('fetches the link on click and never keeps it in the query cache', async () => {
    let requests = 0;
    useBackend([
      http.get('*/api/v1/admin/applications/app-1/documents/att-1', () => {
        requests += 1;
        return ok({ url: 'https://files.example/signed?sig=abc', expires_at: '2026-12-08T10:00:00.000Z' });
      }),
    ]);
    const tab = { location: { href: '' }, close: vi.fn(), opener: {} };
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(tab);
    const user = userEvent.setup();
    renderDetail();
    await screen.findByText('Karim Mia', { selector: 'h1' });

    expect(requests).toBe(0);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(tab.location.href).toBe('https://files.example/signed?sig=abc'));
    expect(requests).toBe(1);
    expect(tab.opener).toBeNull();

    const cached = JSON.stringify(queryClient.getQueryCache().getAll().map((q) => [q.queryKey, q.state.data]));
    expect(cached).not.toContain('signed?sig=abc');
    expect(queryClient.getQueryCache().getAll().some((q) => q.queryKey.includes('documents'))).toBe(false);
    openSpy.mockRestore();
  });
});

describe('staff sidebar', () => {
  const paths = (can, role = ROLES.ADMIN) => visibleStaffNav({ role, can }).flatMap((g) => g.items.map((i) => i.to));

  it('shows every built item to an admin who holds every permission', () => {
    expect(paths(() => true)).toEqual([
      '/admin',
      '/logistics',
      '/admin/users',
      '/admin/staff',
      '/admin/applications',
      '/admin/audit',
      '/admin/listings',
      '/admin/flagged-images',
      '/admin/demand',
      '/admin/reports',
      '/admin/masking-events',
      '/admin/orders',
      '/admin/cancellation-requests',
      '/admin/refunds',
      '/admin/late-payments',
      '/admin/complaints',
      '/admin/crops',
      '/admin/units',
      '/admin/locations',
      '/admin/markets',
      '/admin/price-entries',
      '/admin/settings',
      '/admin/policies',
      '/admin/promotions',
      '/admin/coverage',
      '/admin/aggregation',
      '/logistics/orders',
      '/logistics/pools',
      '/logistics/partners',
      '/logistics/runs',
      '/logistics/shipments',
    ]);
  });

  it('hides each item that needs a permission the admin lacks', () => {
    expect(paths((p) => p !== PERMISSIONS.APPROVALS)).not.toContain('/admin/applications');
    expect(paths((p) => p !== PERMISSIONS.USER_MANAGEMENT)).not.toContain('/admin/users');
    expect(paths((p) => p !== PERMISSIONS.USER_MANAGEMENT)).not.toContain('/admin/staff');
    expect(paths((p) => p !== PERMISSIONS.AUDIT_VIEW)).not.toContain('/admin/audit');
    expect(paths((p) => p !== PERMISSIONS.LISTING_MODERATION)).not.toContain('/admin/flagged-images');
    expect(paths((p) => p !== PERMISSIONS.REPORTS)).not.toContain('/admin/reports');
  });

  it('shows delivery coverage to operations staff with the logistics permission', () => {
    expect(paths((p) => p === PERMISSIONS.LOGISTICS, ROLES.LOGISTICS_OPERATOR)).toContain('/admin/coverage');
    expect(paths((p) => p === PERMISSIONS.LOGISTICS, ROLES.LOGISTICS_OPERATOR)).not.toContain('/admin/settings');
  });

  it('shows only the dashboard to an admin with no permission, and nothing to logistics', () => {
    expect(paths(() => false)).toEqual(['/admin']);
    expect(paths(() => false, ROLES.LOGISTICS_OPERATOR)).toEqual([]);
  });
});
