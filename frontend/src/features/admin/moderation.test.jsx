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
import AdminListingDetailPage from '@/features/admin/pages/AdminListingDetailPage';
import AdminReportDetailPage from '@/features/admin/pages/AdminReportDetailPage';

const ok = (payload) => HttpResponse.json({ success: true, message: 'ok', payload });

vi.setConfig({ testTimeout: 20_000 });

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '9', role: ROLES.ADMIN } });
  server.use(
    http.get('*/api/v1/users/me', () => ok({ id: '9', role: ROLES.ADMIN, permissions: ['listing_moderation', 'reports'] })),
    http.get('*/api/v1/master/units', () => ok([])),
  );
});

function wrap(ui, path) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const photo = (over = {}) => ({
  id: 'p1',
  url: 'https://img.test/p1.jpg',
  gps_missing: true,
  ai_result: 'mismatch',
  ai_crop_name_checked: 'Potato',
  ai_check_automated: true,
  admin_image_decision: null,
  farmer_sent_to_review: false,
  ...over,
});

const revision = (over = {}) => ({
  id: 'r2',
  status: 'pending',
  crop_name_bn: 'ধান',
  crop_name_en: 'Rice',
  variety: 'BR28',
  description: 'Fresh rice',
  district_name_bn: 'ঢাকা',
  district_name_en: 'Dhaka',
  upazila_name_bn: 'সাভার',
  upazila_name_en: 'Savar',
  pickup_area: 'Market',
  packaging: [],
  photos: [photo()],
  submitted_at: '2026-12-08T06:00:00Z',
  ...over,
});

const listing = {
  id: 'l1',
  status: 'live',
  unit_id: '1',
  unit_code: 'kg',
  available_quantity: '100.000',
  asking_price: '45.00',
  live_revision_id: 'r1',
  pending_revision_id: 'r2',
  live_revision: revision({ id: 'r1', status: 'approved', description: 'Rice', photos: [] }),
  latest_revision: revision(),
};

function renderListing() {
  return wrap(
    <Routes>
      <Route path="/admin/listings/:id" element={<AdminListingDetailPage />} />
    </Routes>,
    '/admin/listings/l1',
  );
}

describe('listing review', () => {
  it('marks changed fields and labels the photo check as automated', async () => {
    server.use(http.get('*/api/v1/admin/listings/l1', () => ok(listing)));
    renderListing();

    await screen.findByText('Version waiting for review');
    const rows = document.querySelectorAll('[data-changed]');
    expect([...rows].map((row) => row.textContent)).toEqual([
      expect.stringContaining('Description'),
      expect.stringContaining('Photos'),
    ]);
    expect(screen.getAllByText('Automated check').length).toBeGreaterThan(0);
    expect(screen.getByText('No GPS')).toBeInTheDocument();
    expect(screen.getByText('Seen as: Potato')).toBeInTheDocument();
  });

  it('disables the decision buttons while one is being sent', async () => {
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    let called = 0;
    server.use(
      http.get('*/api/v1/admin/listings/l1', () => ok(listing)),
      http.post('*/api/v1/admin/listing-revisions/r2/approve', async () => {
        called += 1;
        await gate;
        return ok({});
      }),
    );
    const user = userEvent.setup();
    renderListing();

    const approve = (await screen.findAllByRole('button', { name: 'Approve' }))[0];
    await user.click(approve);

    await waitFor(() => expect(approve).toBeDisabled());
    for (const name of ['Ask for changes', 'Reject']) {
      for (const button of screen.getAllByRole('button', { name })) expect(button).toBeDisabled();
    }
    await user.click(approve);
    release();
    await waitFor(() => expect(approve).toBeEnabled());
    expect(called).toBe(1);
  });

  it('needs a reason before a rejection is sent', async () => {
    let body;
    server.use(
      http.get('*/api/v1/admin/listings/l1', () => ok(listing)),
      http.post('*/api/v1/admin/listing-revisions/r2/reject', async ({ request }) => {
        body = await request.json();
        return ok({});
      }),
    );
    const user = userEvent.setup();
    renderListing();

    await user.click((await screen.findAllByRole('button', { name: 'Reject' }))[0]);
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Reject' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByRole('textbox'), 'Photo is not the crop');
    await user.click(confirm);
    await waitFor(() => expect(body).toEqual({ reason: 'Photo is not the crop' }));
  });

  it('does not offer approval while a photo is refused', async () => {
    const refused = revision({ photos: [photo({ admin_image_decision: 'rejected' })] });
    server.use(http.get('*/api/v1/admin/listings/l1', () => ok({ ...listing, latest_revision: refused })));
    renderListing();

    await screen.findByText('A photo in this version was refused. Decide on the photo first.');
    for (const button of screen.getAllByRole('button', { name: 'Approve' })) expect(button).toBeDisabled();
  });
});

describe('report chat', () => {
  const report = {
    id: 'rp1',
    target_type: 'message',
    target_id: '55',
    reason: 'abusive',
    note: null,
    status: 'under_review',
    created_at: '2026-12-08T06:00:00Z',
    reporter: { id: 'u1', full_name: 'Rina', role: 'buyer' },
    target: { id: '55', conversation_id: 'c1', sender_id: 'u2', body: 'Bad words', was_masked: false, created_at: '2026-12-08T05:00:00Z' },
  };

  function renderReport() {
    server.use(http.get('*/api/v1/admin/reports/rp1', () => ok(report)));
    return wrap(
      <Routes>
        <Route path="/admin/reports/:id" element={<AdminReportDetailPage />} />
      </Routes>,
      '/admin/reports/rp1',
    );
  }

  it('shows only the reported message until the chat is read', async () => {
    renderReport();
    await screen.findByText('Bad words');
    expect(screen.queryByText('Full chat')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Read full chat' })).toBeInTheDocument();
  });

  it('asks for a reason of at least 10 characters and warns it is recorded', async () => {
    let calls = 0;
    let body;
    server.use(
      http.post('*/api/v1/admin/conversations/c1/transcript-accesses', async ({ request }) => {
        calls += 1;
        body = await request.json();
        return ok({
          conversation: { id: 'c1', buyer: { id: 'u1', full_name: 'Rina' }, farmer: { id: 'u2', full_name: 'Karim' } },
          items: [{ id: '55', sender_id: 'u2', body: 'Bad words', was_masked: false, created_at: '2026-12-08T05:00:00Z' }],
          next_cursor: null,
        });
      }),
    );
    const user = userEvent.setup();
    renderReport();

    await user.click(await screen.findByRole('button', { name: 'Read full chat' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('This read is recorded. Read only what you need.')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Read full chat' }));
    expect(await within(dialog).findByText('Give a reason of at least 10 characters')).toBeInTheDocument();
    expect(calls).toBe(0);
    await user.type(within(dialog).getByRole('textbox'), 'too short');
    await user.click(within(dialog).getByRole('button', { name: 'Read full chat' }));
    expect(calls).toBe(0);

    await user.clear(within(dialog).getByRole('textbox'));
    await user.type(within(dialog).getByRole('textbox'), 'Checking the threat in this chat');
    await user.click(within(dialog).getByRole('button', { name: 'Read full chat' }));

    await screen.findByText('Full chat');
    expect(body).toEqual({ reason: 'Checking the threat in this chat', report_id: 'rp1' });
    expect(screen.getByText('Reported message')).toBeInTheDocument();
  });
});
