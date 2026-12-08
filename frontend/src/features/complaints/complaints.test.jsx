import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import i18n from '@/i18n';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import { ROLES } from '@/lib/constants';
import { useAuthStore } from '@/stores/authStore';
import { TooltipProvider } from '@/components/ui/tooltip';
import ComplaintDetailPage from '@/features/complaints/pages/ComplaintDetailPage';
import ComplaintFormPage from '@/features/complaints/pages/ComplaintFormPage';
import { notificationLink } from '@/features/notifications/notificationLink';

const ok = (payload, status = 200) =>
  HttpResponse.json({ success: true, message: 'ok', payload }, { status });
const page = (items) => ({
  items,
  pagination: { page: 1, limit: 100, total: items.length, total_pages: 1 },
});

const order = (extra = {}) => ({
  id: 'o1',
  order_number: 'HX-1001',
  my_role: 'buyer',
  order_status: 'confirmed',
  payment_status: 'paid',
  delivery_status: 'delivered',
  acceptance_status: 'pending',
  inspection_ends_at: '2099-01-01T00:00:00Z',
  unit_code: 'kg',
  quantity: '120.000',
  ...extra,
});

const complaint = (extra = {}) => ({
  id: 'c1',
  order_id: 'o1',
  order_number: 'HX-1001',
  type: 'damage',
  description: 'Crates were crushed',
  affected_quantity: '20.000',
  unit_code: 'kg',
  status: 'open',
  resolution: null,
  resolution_reason: null,
  resolved_at: null,
  created_at: '2030-01-10T05:00:00Z',
  my_role: 'buyer',
  responses: [],
  evidence: [],
  ...extra,
});

function renderAt(path) {
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/orders/:id/complaint" element={<ComplaintFormPage />} />
            <Route path="/complaints/:id" element={<ComplaintDetailPage />} />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

function backendForOrder(theOrder = order()) {
  const calls = { posted: 0, body: null };
  server.use(
    http.get('*/api/v1/units', () => ok(page([{ id: '1', code: 'kg', name_bn: 'কেজি', name_en: 'kg' }]))),
    http.get('*/api/v1/orders/o1', () => ok(theOrder)),
    http.post('*/api/v1/orders/o1/complaints', async ({ request }) => {
      calls.posted += 1;
      const form = await request.formData();
      calls.body = Object.fromEntries(['type', 'description', 'affected_quantity'].map((k) => [k, form.get(k)]));
      return ok(complaint(), 201);
    }),
    http.get('*/api/v1/complaints/c1', () => ok(complaint())),
  );
  return calls;
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '1', role: ROLES.BUYER } });
});

afterEach(() => vi.restoreAllMocks());

describe('the complaint form', () => {
  it('is blocked after inspection_ends_at: no form, only the reason', async () => {
    const calls = backendForOrder(order({ inspection_ends_at: '2020-01-01T00:00:00Z' }));
    renderAt('/orders/o1/complaint');

    expect(await screen.findByText(/check time for this delivery has ended/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send report' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('What happened?')).not.toBeInTheDocument();
    expect(calls.posted).toBe(0);
  });

  it('is blocked when a problem was already reported', async () => {
    backendForOrder(order({ acceptance_status: 'complained' }));
    renderAt('/orders/o1/complaint');
    expect(await screen.findByText(/already reported on this delivery/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send report' })).not.toBeInTheDocument();
  });

  it('sends the type, the description and the quantity, then opens the complaint', async () => {
    const calls = backendForOrder();
    renderAt('/orders/o1/complaint');
    const user = userEvent.setup();

    await user.click(await screen.findByLabelText(/Damaged goods/));
    await user.type(screen.getByLabelText('What happened?'), 'Crates were crushed');
    await user.type(screen.getByLabelText(/How much is affected/), '20');
    await user.click(screen.getByRole('button', { name: 'Send report' }));

    await waitFor(() => expect(calls.posted).toBe(1));
    expect(calls.body).toEqual({
      type: 'damage',
      description: 'Crates were crushed',
      affected_quantity: '20',
    });
    // The new complaint is opened.
    expect(await screen.findByText('Reported on')).toBeInTheDocument();
  });

  it('sends nothing when the quantity is more than was ordered or a field is empty', async () => {
    const calls = backendForOrder();
    renderAt('/orders/o1/complaint');
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Send report' }));
    expect((await screen.findAllByText('Fill in this field')).length).toBeGreaterThanOrEqual(2);

    await user.click(screen.getByLabelText(/Damaged goods/));
    await user.type(screen.getByLabelText('What happened?'), 'Crushed');
    await user.type(screen.getByLabelText(/How much is affected/), '121');
    await user.click(screen.getByRole('button', { name: 'Send report' }));
    expect(await screen.findByText('This is more than you ordered')).toBeInTheDocument();
    expect(calls.posted).toBe(0);
  });

  it('shows the server message when the period ended while the buyer was typing', async () => {
    backendForOrder();
    server.use(
      http.post('*/api/v1/orders/o1/complaints', () =>
        HttpResponse.json(
          { success: false, code: 'INSPECTION_PERIOD_ENDED', message: 'ended', errors: [] },
          { status: 409 },
        ),
      ),
    );
    renderAt('/orders/o1/complaint');
    const user = userEvent.setup();

    await user.click(await screen.findByLabelText(/Damaged goods/));
    await user.type(screen.getByLabelText('What happened?'), 'Crushed');
    await user.type(screen.getByLabelText(/How much is affected/), '5');
    await user.click(screen.getByRole('button', { name: 'Send report' }));
    expect(await screen.findByText('The inspection period of this delivery has ended.')).toBeInTheDocument();
  });
});

describe('the complaint page', () => {
  const withEvidence = () =>
    complaint({
      evidence: [{ attachment_id: 'a1', response_id: null, mime_type: 'image/jpeg', byte_size: 204800, created_at: '2030-01-10T05:00:00Z' }],
    });

  it('fetches an evidence link only when the photo is clicked, then opens it', async () => {
    const calls = { link: 0 };
    server.use(
      http.get('*/api/v1/units', () => ok(page([]))),
      http.get('*/api/v1/complaints/c1', () => ok(withEvidence())),
      http.get('*/api/v1/complaints/c1/evidence/a1', () => {
        calls.link += 1;
        return ok({ url: 'https://files.example/signed/a1.jpg', expires_at: '2030-01-10T05:05:00Z' });
      }),
    );
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    renderAt('/complaints/c1');
    const user = userEvent.setup();

    const button = await screen.findByRole('button', { name: /Open photo 1/ });
    expect(calls.link).toBe(0);
    expect(open).not.toHaveBeenCalled();

    await user.click(button);
    await waitFor(() => expect(calls.link).toBe(1));
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith('https://files.example/signed/a1.jpg', '_blank', 'noopener,noreferrer'),
    );
  });

  it('lets the farmer reply while it is open', async () => {
    const calls = { reply: null };
    server.use(
      http.get('*/api/v1/units', () => ok(page([]))),
      http.get('*/api/v1/complaints/c1', () =>
        ok(complaint({ my_role: 'farmer', responses: [{ id: 'r1', author_role: 'buyer', body: 'Please look', created_at: '2030-01-10T06:00:00Z' }] })),
      ),
      http.post('*/api/v1/complaints/c1/responses', async ({ request }) => {
        calls.reply = (await request.formData()).get('body');
        return ok({ id: 'r2', complaint_id: 'c1', author_role: 'farmer', body: calls.reply, evidence_count: 0 }, 201);
      }),
    );
    useAuthStore.setState({ user: { id: '2', role: ROLES.FARMER } });
    renderAt('/complaints/c1');
    const user = userEvent.setup();

    expect(await screen.findByText('Please look')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Your reply'), 'They left the farm intact');
    await user.click(screen.getByRole('button', { name: 'Send reply' }));
    await waitFor(() => expect(calls.reply).toBe('They left the farm intact'));
  });

  it('shows the decision and no reply box once it is resolved', async () => {
    server.use(
      http.get('*/api/v1/units', () => ok(page([]))),
      http.get('*/api/v1/complaints/c1', () =>
        ok(
          complaint({
            status: 'resolved',
            resolution: 'partial_refund',
            resolution_reason: 'Photos show damage',
            resolved_at: '2030-01-12T05:00:00Z',
          }),
        ),
      ),
    );
    renderAt('/complaints/c1');

    const decision = (await screen.findByText('Decision')).closest('[role="alert"]');
    expect(within(decision).getByText('Partly refunded')).toBeInTheDocument();
    expect(within(decision).getByText(/Photos show damage/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send reply' })).not.toBeInTheDocument();
  });

  it('shows "not found" for a complaint of someone else', async () => {
    server.use(
      http.get('*/api/v1/units', () => ok(page([]))),
      http.get('*/api/v1/complaints/c1', () =>
        HttpResponse.json(
          { success: false, code: 'COMPLAINT_NOT_FOUND', message: 'Complaint not found', errors: [] },
          { status: 404 },
        ),
      ),
    );
    renderAt('/complaints/c1');
    expect((await screen.findAllByText(/could not find|not found/i)).length).toBeGreaterThan(0);
  });
});

describe('notifications', () => {
  it('lead to the complaint', () => {
    expect(notificationLink({ entity_type: 'complaint', entity_id: 'c1' }, ROLES.FARMER)).toBe('/complaints/c1');
  });
});
