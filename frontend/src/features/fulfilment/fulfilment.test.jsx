import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
import OrderDetailPage from '@/features/orders/pages/OrderDetailPage';

const ok = (payload, status = 200) =>
  HttpResponse.json({ success: true, message: 'ok', payload }, { status });
const fail = (status, code, message) =>
  HttpResponse.json({ success: false, code, message, errors: [] }, { status });
const page = (items) => ({
  items,
  pagination: { page: 1, limit: 100, total: items.length, total_pages: 1 },
});
const policy = { version: 1, body_bn: 'নীতি', body_en: 'Policy', effective_from: '2026-01-01T00:00:00Z' };

const order = (extra = {}) => ({
  id: 'o1',
  order_number: 'HX-1001',
  my_role: 'farmer',
  order_status: 'confirmed',
  payment_status: 'paid',
  delivery_status: 'scheduled',
  acceptance_status: 'not_applicable',
  snapshot_version: 1,
  pending_change: null,
  counterpart: { id: '2', full_name: 'Rahim Buyer', role: 'buyer', is_verified_farmer: false },
  crop_name_bn: 'আলু',
  crop_name_en: 'Potato',
  unit_code: 'kg',
  quantity: '120.000',
  unit_price: '45.00',
  subtotal: '5400.00',
  requested_delivery_date: '2026-12-20',
  delivery_plan: null,
  delivery_address: { district_name_en: 'Dhaka', upazila_name_en: 'Savar' },
  refund_total: '0.00',
  ...extra,
});

const saved = {
  order_id: 'o1',
  pickup_location: 'Savar bazaar',
  pickup_window_start: '2030-01-10T03:00:00Z',
  pickup_window_end: '2030-01-10T11:00:00Z',
  packaging_details: '40 kg jute sacks',
  package_count: 12,
  ready_at: null,
  created_at: '2030-01-01T00:00:00Z',
  updated_at: '2030-01-01T00:00:00Z',
};

const shipmentPayload = (extra = {}) => ({
  order_id: 'o1',
  order_number: 'HX-1001',
  my_role: 'farmer',
  order_status: 'confirmed',
  delivery_status: 'picked_up',
  acceptance_status: 'not_applicable',
  inspection_ends_at: null,
  schedule: { pickup_window_start: '2030-01-10T03:00:00Z', pickup_window_end: '2030-01-10T11:00:00Z' },
  shipment: {
    id: 's1',
    status: 'in_transit',
    failed_attempts: 0,
    scheduled_at: '2030-01-09T00:00:00Z',
    delivered_at: null,
  },
  events: [
    { id: '1', status: 'scheduled', reason: null, occurred_at: '2030-01-09T00:00:00Z' },
    { id: '2', status: 'picked_up', reason: null, occurred_at: '2030-01-10T05:00:00Z' },
    { id: '3', status: 'in_transit', reason: null, occurred_at: '2030-01-10T07:00:00Z' },
  ],
  ...extra,
});

const record = {
  order_id: 'o1',
  order_number: 'HX-1001',
  my_role: 'farmer',
  unit_code: 'kg',
  quantity_tolerance_pct: '5.00',
  pickup_record: {
    id: 'r1',
    picked_up_at: '2030-01-10T05:00:00Z',
    package_count: 12,
    actual_quantity: '125.000',
    actual_kg: '125.000',
    operator_grade: 'A',
    farmer_acknowledged: true,
  },
  quantity_adjustment: {
    id: 'q1',
    kind: 'excess',
    ordered_qty: '120.000',
    actual_qty: '125.000',
    within_tolerance: false,
    extra_charge: '250.00',
    buyer_decision: 'approved',
    price_adjustment: '250.00',
  },
};

/** The farmer's saved preparation lives in `state`, so a PUT then a GET shows what was saved. */
function backend({
  theOrder = order(),
  preparation = null,
  shipment = shipmentPayload(),
  pickupRecord = { pickup_record: null, quantity_adjustment: null },
  handlers = [],
} = {}) {
  const state = { preparation, puts: [], readyCalls: 0 };
  server.use(
    ...handlers,
    http.get('*/api/v1/units', () => ok(page([{ id: '1', code: 'kg', name_bn: 'কেজি', name_en: 'kg' }]))),
    http.get('*/api/v1/orders/o1', () => ok(theOrder)),
    http.get('*/api/v1/orders/o1/history', () => ok({ items: [], next_cursor: null })),
    http.get('*/api/v1/orders/o1/policies', () =>
      ok({ cancellation: policy, adjustment: policy, settlement: policy }),
    ),
    http.get('*/api/v1/orders/o1/aggregation', () => ok({ applies: false })),
    http.get('*/api/v1/orders/o1/pickup-record', () => ok(pickupRecord)),
    http.get('*/api/v1/orders/o1/shipment', () => ok(shipment)),
    http.get('*/api/v1/orders/o1/pickup-preparation', () =>
      state.preparation
        ? ok(state.preparation)
        : fail(404, 'PICKUP_PREPARATION_NOT_FOUND', 'This order has no pickup preparation yet'),
    ),
    http.put('*/api/v1/orders/o1/pickup-preparation', async ({ request }) => {
      const body = await request.json();
      state.puts.push(body);
      state.preparation = {
        ...saved,
        ...body,
        pickup_window_start: body.pickup_window_start,
        pickup_window_end: body.pickup_window_end,
      };
      return ok(state.preparation);
    }),
    http.post('*/api/v1/orders/o1/ready-for-pickup', () => {
      state.readyCalls += 1;
      state.preparation = { ...state.preparation, ready_at: '2030-01-02T00:00:00Z' };
      return ok(state.preparation);
    }),
  );
  return state;
}

function renderPage() {
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <MemoryRouter initialEntries={['/orders/o1']}>
          <Routes>
            <Route path="/orders/:id" element={<OrderDetailPage />} />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

const login = (role) =>
  useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '1', role } });
const readyButton = () => screen.findByRole('button', { name: 'Ready for pickup' });

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  useAuthStore.setState({ status: 'anonymous', accessToken: null, user: null });
});

describe('the farmer pickup card', () => {
  it('keeps "Ready for pickup" off until the details are saved', async () => {
    login(ROLES.FARMER);
    backend();
    renderPage();
    const button = await readyButton();
    expect(button).toBeDisabled();
    expect(screen.getByText('Save the pickup details first.')).toBeInTheDocument();
  });

  it('keeps it off while the order is unpaid, even with saved details', async () => {
    login(ROLES.FARMER);
    backend({
      theOrder: order({ order_status: 'awaiting_payment', payment_status: 'unpaid' }),
      preparation: saved,
    });
    renderPage();
    const button = await readyButton();
    expect(button).toBeDisabled();
    expect(
      screen.getByText('You can mark the order ready once the buyer has paid.'),
    ).toBeInTheDocument();
  });

  it('saves the details in UTC, then lets a paid order be marked ready after a confirm', async () => {
    const user = userEvent.setup();
    login(ROLES.FARMER);
    const state = backend();
    renderPage();
    expect(await readyButton()).toBeDisabled();

    await user.type(screen.getByLabelText('Pickup place'), 'Savar bazaar');
    fireEvent.change(screen.getByLabelText('Available from'), { target: { value: '2030-01-10T09:00' } });
    fireEvent.change(screen.getByLabelText('Available until'), { target: { value: '2030-01-10T17:00' } });
    await user.type(screen.getByLabelText('How the goods are packed'), '40 kg jute sacks');
    await user.type(screen.getByLabelText('Number of packages'), '12');
    await user.click(screen.getByRole('button', { name: 'Save pickup details' }));

    await waitFor(() => expect(state.puts).toHaveLength(1));
    expect(state.puts[0]).toEqual({
      pickup_location: 'Savar bazaar',
      pickup_window_start: '2030-01-10T03:00:00.000Z',
      pickup_window_end: '2030-01-10T11:00:00.000Z',
      packaging_details: '40 kg jute sacks',
      package_count: 12,
    });

    await waitFor(() => expect(screen.getByRole('button', { name: 'Ready for pickup' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Ready for pickup' }));
    await user.click(await screen.findByRole('button', { name: 'Mark ready' }));
    await waitFor(() => expect(state.readyCalls).toBe(1));
    expect(await screen.findByText(/Marked ready for pickup\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ready for pickup' })).not.toBeInTheDocument();
  });

  it('puts the server field errors on the fields', async () => {
    const user = userEvent.setup();
    login(ROLES.FARMER);
    backend({
      preparation: saved,
      handlers: [
        http.put('*/api/v1/orders/o1/pickup-preparation', () =>
          HttpResponse.json(
            {
              success: false,
              code: 'VALIDATION_FAILED',
              message: 'Invalid',
              errors: [{ field: 'pickup_window_end', message: 'The pickup window must end in the future' }],
            },
            { status: 422 },
          ),
        ),
      ],
    });
    renderPage();
    await screen.findByDisplayValue('Savar bazaar');
    await user.click(screen.getByRole('button', { name: 'Save pickup details' }));
    expect(
      await screen.findByText('The pickup window must end in the future'),
    ).toBeInTheDocument();
  });

  it('is not drawn for the buyer', async () => {
    login(ROLES.BUYER);
    backend({ theOrder: order({ my_role: ROLES.BUYER }), shipment: shipmentPayload({ my_role: 'buyer' }) });
    renderPage();
    await screen.findByText('Pickup and delivery');
    expect(screen.queryByText('Pickup details')).not.toBeInTheDocument();
  });
});

describe('the delivery card', () => {
  it('shows the shipment events newest first and the pickup record, with no contact details', async () => {
    login(ROLES.FARMER);
    backend({ preparation: saved, pickupRecord: record });
    renderPage();
    await screen.findByText('Delivery updates');
    const inTransit = screen.getAllByText('In transit').at(-1);
    const scheduled = screen.getAllByText('Scheduled').at(-1);
    expect(inTransit.compareDocumentPosition(scheduled) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    expect(await screen.findByText('Pickup record')).toBeInTheDocument();
    expect(screen.getByText('125 kg')).toBeInTheDocument();
    expect(screen.getByText('A')).toBeInTheDocument();
    expect(screen.getByText('More than ordered. The buyer agreed to pay for the extra.')).toBeInTheDocument();
    // The farmer sees no money on the adjustment.
    expect(screen.queryByText('৳250.00')).not.toBeInTheDocument();

    // No phone number or call link anywhere on the page: parties exchange none (FR-1f).
    expect(document.body.querySelector('a[href^="tel:"]')).toBeNull();
    expect(document.body.textContent).not.toMatch(/\+?8801\d{9}|\b01\d{9}\b/);
  });

  it('shows the buyer the extra charge they agreed to, and the delivery window', async () => {
    login(ROLES.BUYER);
    backend({
      theOrder: order({ my_role: ROLES.BUYER, total_payable: '5700.00', platform_charge: '100.00' }),
      shipment: shipmentPayload({
        my_role: 'buyer',
        schedule: {
          delivery_window_start: '2030-01-12T03:00:00Z',
          delivery_window_end: '2030-01-12T11:00:00Z',
        },
      }),
      pickupRecord: { ...record, my_role: 'buyer' },
    });
    renderPage();
    await screen.findByText('Delivery updates');
    expect(screen.getAllByText('Delivery window').length).toBeGreaterThan(0);
    expect(await screen.findByText('৳250.00')).toBeInTheDocument();
  });

  it('says so when nothing has been collected or assigned yet', async () => {
    login(ROLES.BUYER);
    backend({
      theOrder: order({ my_role: ROLES.BUYER }),
      shipment: shipmentPayload({ my_role: 'buyer', schedule: null, shipment: null, events: [] }),
    });
    renderPage();
    expect(await screen.findByText('Not assigned to a delivery yet')).toBeInTheDocument();
    expect(screen.getByText('No delivery updates yet.')).toBeInTheDocument();
    expect(screen.getByText('The goods have not been collected yet.')).toBeInTheDocument();
  });

  it('is not drawn for an unpaid order', async () => {
    login(ROLES.BUYER);
    backend({
      theOrder: order({ my_role: ROLES.BUYER, order_status: 'awaiting_payment', payment_status: 'unpaid' }),
    });
    renderPage();
    await screen.findByText('Delivery');
    expect(screen.queryByText('Pickup and delivery')).not.toBeInTheDocument();
  });
});
