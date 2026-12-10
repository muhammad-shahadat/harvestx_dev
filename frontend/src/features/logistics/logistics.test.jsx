import { beforeEach, describe, expect, it, vi } from 'vitest';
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
import LogisticsShipmentDetailPage from '@/features/logistics/pages/LogisticsShipmentDetailPage';
import LogisticsPoolsPage from '@/features/logistics/pages/LogisticsPoolsPage';

vi.setConfig({ testTimeout: 20_000 });

const ok = (payload, status = 200) =>
  HttpResponse.json({ success: true, message: 'ok', payload }, { status });
const paged = (items) => ({
  items,
  pagination: { page: 1, limit: 20, total: items.length, total_pages: 1 },
});

const shipment = (extra = {}) => ({
  id: 's1',
  order_id: 'o1',
  order_number: 'HX-2001',
  status: 'scheduled',
  failed_attempts: 0,
  scheduled_at: '2030-01-09T05:00:00Z',
  delivered_at: null,
  updated_at: '2030-01-09T05:00:00Z',
  run_id: 'r1',
  run_status: 'dispatched',
  run_date: '2030-01-10',
  partner_id: 'p1',
  partner_name: 'Fast Trucks',
  order_status: 'confirmed',
  payment_status: 'paid',
  delivery_status: 'scheduled',
  acceptance_status: 'not_applicable',
  inspection_ends_at: null,
  crop_name_bn: 'আলু',
  crop_name_en: 'Potato',
  unit_code: 'kg',
  quantity: '120.000',
  destination: { district_name_en: 'Dhaka', upazila_name_en: 'Savar' },
  has_confirmation_code: true,
  events: [
    {
      id: '1',
      status: 'scheduled',
      reason: null,
      notes: null,
      recorded_by: 'u1',
      occurred_at: '2030-01-09T05:00:00Z',
    },
  ],
  delivery_attempts: [],
  pickup_record: null,
  receipt_proofs: [],
  ...extra,
});

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  server.use(
    http.get('*/api/v1/units', () =>
      ok(paged([{ id: 1, code: 'kg', name_bn: 'কেজি', name_en: 'kg' }])),
    ),
  );
});

function signIn(role) {
  useAuthStore.setState({
    status: 'authenticated',
    accessToken: 't',
    user: { id: '9', role, account_status: 'active' },
  });
}

function showShipment(data, role = ROLES.LOGISTICS_OPERATOR) {
  signIn(role);
  server.use(http.get('*/api/v1/logistics/shipments/s1', () => ok(data)));
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <MemoryRouter initialEntries={['/logistics/shipments/s1']}>
          <Routes>
            <Route path="/logistics/shipments/:id" element={<LogisticsShipmentDetailPage />} />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe('pickup record', () => {
  it('needs a photo or the farmer acknowledgement before it is sent', async () => {
    let received = null;
    server.use(
      http.post('*/api/v1/logistics/shipments/s1/pickup-record', async ({ request }) => {
        const form = await request.formData();
        received = Object.fromEntries(form.entries());
        return ok(
          {
            pickup_record: { id: 'pr1' },
            quantity_adjustment: null,
            shipment: shipment({ status: 'picked_up' }),
          },
          201,
        );
      }),
    );
    const user = userEvent.setup();
    showShipment(shipment());

    await user.click(await screen.findByRole('button', { name: 'Record pickup' }));
    await user.type(screen.getByLabelText('Quantity collected'), '118.500');
    await user.type(screen.getByLabelText('Number of packages'), '12');
    await user.click(screen.getByRole('radio', { name: 'A' }));
    await user.click(screen.getByRole('button', { name: 'Save pickup' }));

    // No photo and no acknowledgement: the form says so and nothing is sent.
    expect(
      await screen.findByText('Add a handover photo, or tick that the farmer acknowledged it'),
    ).toBeInTheDocument();
    expect(received).toBeNull();

    await user.click(screen.getByLabelText('The farmer acknowledged the handover'));
    await user.click(screen.getByRole('button', { name: 'Save pickup' }));

    await waitFor(() => expect(received).not.toBeNull());
    expect(received).toMatchObject({
      actual_quantity: '118.500',
      package_count: '12',
      operator_grade: 'A',
      farmer_acknowledged: 'true',
    });
  });

  it('sends the photo when one is added instead of the acknowledgement', async () => {
    let received = null;
    server.use(
      http.post('*/api/v1/logistics/shipments/s1/pickup-record', async ({ request }) => {
        const form = await request.formData();
        received = { ack: form.get('farmer_acknowledged'), files: form.getAll('evidence') };
        return ok(
          {
            pickup_record: { id: 'pr1' },
            quantity_adjustment: null,
            shipment: shipment({ status: 'picked_up' }),
          },
          201,
        );
      }),
    );
    const user = userEvent.setup();
    showShipment(shipment());

    await user.click(await screen.findByRole('button', { name: 'Record pickup' }));
    await user.type(screen.getByLabelText('Quantity collected'), '120');
    await user.type(screen.getByLabelText('Number of packages'), '3');
    await user.click(screen.getByRole('radio', { name: 'B' }));
    const photo = new File(['x'], 'handover.jpg', { type: 'image/jpeg' });
    await user.upload(document.querySelector('input[type="file"]'), photo);
    await user.click(screen.getByRole('button', { name: 'Save pickup' }));

    await waitFor(() => expect(received).not.toBeNull());
    expect(received.ack).toBe('false');
    expect(received.files).toHaveLength(1);
  });
});

describe('delivered', () => {
  it('stays disabled until a proof of receipt exists', async () => {
    showShipment(shipment({ status: 'in_transit', delivery_status: 'in_transit' }));
    const button = await screen.findByRole('button', { name: 'Mark delivered' });
    expect(button).toBeDisabled();
    expect(screen.getByText('Record the proof of receipt first.')).toBeInTheDocument();
  });

  it('can be pressed once a proof exists, and then asks before it sends', async () => {
    let sent = null;
    server.use(
      http.post('*/api/v1/logistics/shipments/s1/status-updates', async ({ request }) => {
        sent = await request.json();
        return ok({ shipment: shipment({ status: 'delivered' }), reason_masked: false }, 201);
      }),
    );
    const user = userEvent.setup();
    showShipment(
      shipment({
        status: 'in_transit',
        delivery_status: 'in_transit',
        receipt_proofs: [
          {
            id: 'rp1',
            shipment_id: 's1',
            method: 'confirmation_code',
            recorded_at: '2030-01-10T07:00:00Z',
            file: null,
          },
        ],
      }),
    );
    const button = await screen.findByRole('button', { name: 'Mark delivered' });
    expect(button).toBeEnabled();
    await user.click(button);
    expect(sent).toBeNull();
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Mark delivered' }));
    await waitFor(() => expect(sent).toEqual({ status: 'delivered' }));
  });
});

describe('resolve exception', () => {
  const exception = () =>
    shipment({
      status: 'delivery_exception',
      delivery_status: 'delivery_exception',
      failed_attempts: 3,
    });

  it('is hidden from a logistics operator, who is told an administrator decides', async () => {
    showShipment(exception(), ROLES.LOGISTICS_OPERATOR);
    expect(
      await screen.findByText('An administrator decides what happens next.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resolve exception' })).not.toBeInTheDocument();
  });

  it('is offered to an administrator', async () => {
    showShipment(exception(), ROLES.ADMIN);
    expect(await screen.findByRole('button', { name: 'Resolve exception' })).toBeInTheDocument();
    expect(
      screen.queryByText('An administrator decides what happens next.'),
    ).not.toBeInTheDocument();
  });
});

describe('pools', () => {
  const pool = (extra = {}) => ({
    id: 'pool1',
    district_id: 1,
    district_name_bn: 'ঢাকা',
    district_name_en: 'Dhaka',
    crop_id: 5,
    crop_name_bn: 'টমেটো',
    crop_name_en: 'Tomato',
    status: 'reached',
    total_kg: '520.000',
    threshold_kg: '500.000',
    opened_at: '2030-01-01T00:00:00Z',
    deadline_at: '2030-01-05T00:00:00Z',
    reached_at: '2030-01-03T00:00:00Z',
    closed_at: null,
    waiting_order_count: 0,
    confirmed_order_count: 4,
    released_kg: '40.000',
    ...extra,
  });

  it('asks before it closes a reached pool, and marks a reduced one', async () => {
    let closed = null;
    server.use(
      http.get('*/api/v1/logistics/aggregation-pools', () => ok(paged([pool()]))),
      http.post('*/api/v1/logistics/aggregation-pools/pool1/close', async ({ request }) => {
        closed = await request.json();
        return ok(pool({ status: 'closed' }));
      }),
    );
    signIn(ROLES.LOGISTICS_OPERATOR);
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <MemoryRouter initialEntries={['/logistics/pools']}>
            <LogisticsPoolsPage />
          </MemoryRouter>
        </TooltipProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Tomato')).toBeInTheDocument();
    expect(screen.getByText('Reduced')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close pool' }));
    expect(closed).toBeNull();
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Close pool' }));
    await waitFor(() => expect(closed).toEqual({}));
  });
});
