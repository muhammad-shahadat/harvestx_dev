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
import EditPermissionsDialog from '@/features/admin/components/EditPermissionsDialog';
import AdminHomePage from '@/features/dashboards/pages/AdminHomePage';
import AdminUserDetailPage from '@/features/admin/pages/AdminUserDetailPage';
import { adminCards } from '@/features/dashboards/adminDashboard';
import { userActions } from '@/features/admin/userActions';
import { auditFilterErrors } from '@/features/admin/auditFilters';
import { staffSchema, toStaffBody } from '@/features/admin/schemas';

const ok = (payload) => HttpResponse.json({ success: true, message: 'ok', payload });

vi.setConfig({ testTimeout: 20_000 });

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '9', role: ROLES.ADMIN } });
});

function wrap(ui, path = '/') {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('staff permissions form', () => {
  it('sends the full set, not only the change', async () => {
    let body;
    server.use(
      http.put('*/api/v1/admin/staff/s1/permissions', async ({ request }) => {
        body = await request.json();
        return ok({});
      }),
    );
    const staff = { id: 's1', full_name: 'Rina Das', permissions: ['approvals', 'audit_view'] };
    const user = userEvent.setup();
    wrap(<EditPermissionsDialog staff={staff} onClose={() => {}} />);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('checkbox', { name: 'Approve applications' })).toBeChecked();
    await user.click(within(dialog).getByRole('checkbox', { name: 'Logistics' }));
    await user.click(within(dialog).getByRole('checkbox', { name: 'Audit log' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(body).toEqual({ permissions: ['approvals', 'logistics'] }));
  });

  it('can send an empty set', async () => {
    let body;
    server.use(
      http.put('*/api/v1/admin/staff/s1/permissions', async ({ request }) => {
        body = await request.json();
        return ok({});
      }),
    );
    const user = userEvent.setup();
    wrap(<EditPermissionsDialog staff={{ id: 's1', full_name: 'Rina Das', permissions: ['reports'] }} onClose={() => {}} />);
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Handle reports and support' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(body).toEqual({ permissions: [] }));
  });
});

describe('staff form rules', () => {
  const valid = { full_name: ' Rina ', email: 'rina@example.com', role: ROLES.ADMIN, permissions: ['reports', 'approvals'] };

  it('accepts admin or logistics with any permission list, even empty', () => {
    expect(staffSchema.safeParse(valid).success).toBe(true);
    expect(staffSchema.safeParse({ ...valid, permissions: [] }).success).toBe(true);
    expect(staffSchema.safeParse({ ...valid, role: ROLES.BUYER }).success).toBe(false);
    expect(staffSchema.safeParse({ ...valid, permissions: ['everything'] }).success).toBe(false);
    expect(staffSchema.safeParse({ ...valid, email: 'nope' }).success).toBe(false);
  });

  it('builds the body with trimmed text and permissions in a fixed order', () => {
    expect(toStaffBody(valid)).toEqual({
      full_name: 'Rina',
      email: 'rina@example.com',
      role: ROLES.ADMIN,
      permissions: ['approvals', 'reports'],
    });
  });
});

describe('admin dashboard', () => {
  it('draws only the sections present in the payload', async () => {
    server.use(
      http.get('*/api/v1/dashboards/admin', () =>
        ok({
          pending_approvals: { count: 3, items: [] },
          refunds: { counts: { requested: 2, processed: 5 }, items: [] },
        }),
      ),
    );
    wrap(<AdminHomePage />);
    await screen.findByRole('heading', { name: 'Admin dashboard' });
    expect(screen.getByText('Applications waiting')).toBeInTheDocument();
    expect(screen.getByText('Refunds to finish')).toBeInTheDocument();
    for (const missing of ['Flagged images', 'Open reports', 'Open complaints', 'Payment mismatches', 'Payouts to finish']) {
      expect(screen.queryByText(missing)).not.toBeInTheDocument();
    }
    // No logistics permission: no pools chart.
    expect(screen.queryByText('Aggregation pools')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Applications waiting/ })).toHaveAttribute('href', '/admin/applications');
  });

  it('counts refunds and payouts that still need somebody', () => {
    const cards = adminCards({
      refunds: { counts: { requested: 2, approved: 1, processed: 9 } },
      payouts: { counts: { pending: 1, paid: 7, failed: 2 } },
    });
    expect(cards).toEqual([
      { key: 'refunds', to: '/admin/refunds', count: 3 },
      { key: 'payouts', to: '/admin/payouts', count: 3 },
    ]);
  });
});

describe('user actions', () => {
  const farmer = { role: ROLES.FARMER, account_status: 'active' };

  it('offers actions that fit the account state', () => {
    expect(userActions(farmer, { canApprove: false })).toEqual(['suspend', 'ban']);
    expect(userActions({ ...farmer, account_status: 'suspended' }, { canApprove: false })).toEqual(['ban', 'reinstate']);
    expect(userActions({ ...farmer, account_status: 'banned' }, { canApprove: false })).toEqual(['reinstate']);
    expect(userActions({ role: ROLES.BUYER, account_status: 'deactivated' }, { canApprove: true })).toEqual([]);
  });

  it('offers withdrawing verification only to a farmer, and only with approvals', () => {
    expect(userActions(farmer, { canApprove: true })).toContain('withdraw-verification');
    expect(userActions(farmer, { canApprove: false })).not.toContain('withdraw-verification');
    expect(userActions({ role: ROLES.BUYER, account_status: 'active' }, { canApprove: true })).not.toContain('withdraw-verification');
  });

  it('offers nothing on a staff account', () => {
    expect(userActions({ role: ROLES.ADMIN, account_status: 'active' }, { canApprove: true })).toEqual([]);
  });
});

describe('audit filters', () => {
  it('rejects a bad actor id and a backwards date range', () => {
    expect(auditFilterErrors({ actor_id: '123' })).toEqual({ actor_id: 'admin.audit.actorInvalid' });
    expect(auditFilterErrors({ actor_id: '0b2f3c1e-8f0a-4c52-9a3b-1a2b3c4d5e6f' })).toEqual({});
    expect(auditFilterErrors({ from: '2026-12-09', to: '2026-12-01' })).toEqual({ to: 'admin.audit.rangeInvalid' });
    expect(auditFilterErrors({ from: '2026-12-01', to: '2026-12-09' })).toEqual({});
  });
});

describe('user detail', () => {
  const user = {
    id: 'u1',
    email: 'karim@example.com',
    full_name: 'Karim Mia',
    mobile_number: '01712345678',
    preferred_language: 'bn',
    role: ROLES.FARMER,
    account_status: 'active',
    email_verified_at: '2026-11-01T05:00:00.000Z',
    last_login_at: null,
    created_at: '2026-10-01T05:00:00.000Z',
    farmer_profile: { verified_at: '2026-11-02T05:00:00.000Z' },
    buyer_profile: null,
    restrictions: [{ id: 'r1', action: 'suspend', reason: 'Spam', actor_id: '9', created_at: '2026-11-10T05:00:00.000Z' }],
  };

  function open(permissions) {
    server.use(
      http.get('*/api/v1/admin/users/u1', () => ok(user)),
      http.get('*/api/v1/users/me', () => ok({ id: '9', role: ROLES.ADMIN, permissions })),
    );
    return wrap(
      <Routes>
        <Route path="/admin/users/:id" element={<AdminUserDetailPage />} />
      </Routes>,
      '/admin/users/u1',
    );
  }

  it('hides withdraw verification without the approvals permission', async () => {
    open(['user_management']);
    await screen.findByText('Karim Mia', { selector: 'h1' });
    expect(screen.getByText('Spam')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Suspend' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Withdraw verification' })).not.toBeInTheDocument();
  });

  it('shows it with approvals, and a suspend needs a reason', async () => {
    let body;
    server.use(
      http.post('*/api/v1/admin/users/u1/suspend', async ({ request }) => {
        body = await request.json();
        return ok({ id: 'u1', account_status: 'suspended' });
      }),
    );
    const u = userEvent.setup();
    open(['user_management', 'approvals']);
    await screen.findByText('Karim Mia', { selector: 'h1' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Withdraw verification' })).toBeInTheDocument());

    await u.click(screen.getByRole('button', { name: 'Suspend' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Suspend' });
    expect(confirm).toBeDisabled();
    await u.click(within(dialog).getByRole('textbox'));
    await u.paste('Abuse');
    await u.click(confirm);
    await waitFor(() => expect(body).toEqual({ reason: 'Abuse' }));
  });
});
