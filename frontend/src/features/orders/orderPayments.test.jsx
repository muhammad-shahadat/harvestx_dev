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
import OrderDetailPage from '@/features/orders/pages/OrderDetailPage';
import { getOrderActions, ORDER_ACTIONS, showsPaymentRecords } from '@/features/orders/orderActions';

const ok = (payload, status = 200) =>
  HttpResponse.json({ success: true, message: 'ok', payload }, { status });
const fail = (status, code, message) =>
  HttpResponse.json({ success: false, code, message, errors: [] }, { status });
const page = (items) => ({
  items,
  pagination: { page: 1, limit: 100, total: items.length, total_pages: 1 },
});

const policy = { version: 1, body_bn: 'নীতি', body_en: 'Policy', effective_from: '2026-01-01T00:00:00Z' };

const paidOrder = (extra = {}) => ({
  id: 'o1',
  order_number: 'HX-1001',
  my_role: 'buyer',
  order_status: 'confirmed',
  payment_status: 'paid',
  delivery_status: 'scheduled',
  acceptance_status: 'not_applicable',
  snapshot_version: 1,
  pending_change: null,
  counterpart: { id: '2', full_name: 'Karim Farmer', role: 'farmer', is_verified_farmer: true },
  crop_name_bn: 'আলু',
  crop_name_en: 'Potato',
  unit_code: 'kg',
  quantity: '120.000',
  unit_price: '45.00',
  subtotal: '5400.00',
  platform_charge: '100.00',
  delivery_charge: '200.00',
  discount: '0.00',
  total_payable: '5700.00',
  requested_delivery_date: '2026-12-20',
  delivery_plan: null,
  delivery_address: { district_name_en: 'Dhaka', upazila_name_en: 'Savar', address_line: '12 Lake Road' },
  refund_total: '0.00',
  ...extra,
});

const attempt = (n, status, extra = {}) => ({
  id: `p${n}`,
  order_id: 'o1',
  attempt_no: n,
  gateway: 'fake',
  merchant_ref: `ref-${n}`,
  provider_txn_id: null,
  amount: '5700.00',
  currency: 'BDT',
  status,
  is_late: false,
  late_resolution: null,
  initiated_at: '2026-12-08T10:00:00Z',
  verified_at: null,
  updated_at: '2026-12-08T10:00:00Z',
  ...extra,
});

const invoice = {
  id: 'i1',
  order_id: 'o1',
  payment_id: 'p2',
  kind: 'receipt',
  document_number: 'RCT-0001',
  amounts: { amount_paid: '5700.00', total_payable: '5700.00', currency: 'BDT' },
  issued_at: '2026-12-08T11:00:00Z',
};

function backend({
  order = paidOrder(),
  payments = [attempt(2, 'succeeded'), attempt(1, 'failed')],
  invoices = [invoice],
  refunds = [],
  handlers = [],
} = {}) {
  // MSW matches in the order given, so a test's own handlers go first and override the defaults below.
  server.use(
    ...handlers,
    http.get('*/api/v1/units', () => ok(page([]))),
    http.get('*/api/v1/orders/o1', () => ok(order)),
    http.get('*/api/v1/orders/o1/history', () => ok({ items: [], next_cursor: null })),
    http.get('*/api/v1/orders/o1/policies', () =>
      ok({ cancellation: policy, adjustment: policy, settlement: policy }),
    ),
    http.get('*/api/v1/orders/o1/aggregation', () => ok({ applies: false })),
    http.get('*/api/v1/orders/o1/pickup-record', () =>
      ok({ pickup_record: null, quantity_adjustment: null }),
    ),
    http.get('*/api/v1/orders/o1/payments', () => ok(page(payments))),
    http.get('*/api/v1/orders/o1/invoices', () => ok(page(invoices))),
    http.get('*/api/v1/orders/o1/refunds', () => ok(page(refunds))),
  );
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
// The panel draws a card (desktop) and a bar (mobile); jsdom has no CSS, so both are in the page.
const firstButton = (name) => screen.getAllByRole('button', { name })[0];

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  useAuthStore.setState({ status: 'anonymous', accessToken: null, user: null });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the payments section', () => {
  it('lists the attempts in the order the server sends them, with status and amount', async () => {
    login(ROLES.BUYER);
    backend();
    renderPage();
    const first = await screen.findByText('Attempt 2');
    const second = screen.getByText('Attempt 1');
    // Newest first: attempt 2 comes before attempt 1 in the page.
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Succeeded')).toBeInTheDocument();
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getAllByText('৳5,700.00').length).toBeGreaterThan(0);
  });

  it('says when there are no documents or refunds', async () => {
    login(ROLES.BUYER);
    backend({ invoices: [], refunds: [] });
    renderPage();
    expect(await screen.findByText(/No invoices or receipts yet/)).toBeInTheDocument();
    expect(screen.getByText('No refunds.')).toBeInTheDocument();
  });

  it('shows each refund with its status and amount', async () => {
    login(ROLES.BUYER);
    backend({
      refunds: [
        {
          id: 'r1',
          order_id: 'o1',
          payment_id: 'p2',
          amount: '1200.50',
          currency: 'BDT',
          reason: 'Part of the crop was short',
          status: 'processed',
          created_at: '2026-12-09T10:00:00Z',
        },
      ],
    });
    renderPage();
    expect(await screen.findByText('Processed')).toBeInTheDocument();
    expect(screen.getByText('৳1,200.50')).toBeInTheDocument();
    expect(screen.getByText('Part of the crop was short')).toBeInTheDocument();
  });

  it('is not asked for by the farmer, who has no access to it', async () => {
    login(ROLES.FARMER);
    let asked = false;
    const record = () => {
      asked = true;
      return ok(page([]));
    };
    backend({
      order: { ...paidOrder(), my_role: 'farmer' },
      handlers: [
        http.get('*/api/v1/orders/o1/payments', record),
        http.get('*/api/v1/orders/o1/invoices', record),
        http.get('*/api/v1/orders/o1/refunds', record),
      ],
    });
    renderPage();
    await screen.findByText('Order HX-1001');
    expect(screen.queryByText('Payments and documents')).not.toBeInTheDocument();
    expect(asked).toBe(false);
  });

  it('opens an invoice through a blob in a new tab and never renders its HTML in the page', async () => {
    login(ROLES.BUYER);
    const html = '<!DOCTYPE html><html><body><h1>SECRET-INVOICE-BODY</h1></body></html>';
    backend({
      handlers: [
        http.get(
          '*/api/v1/invoices/i1/download',
          () =>
            new HttpResponse(html, {
              headers: {
                'Content-Type': 'text/html; charset=utf-8',
                'Content-Disposition': 'attachment; filename="RCT-0001.html"',
              },
            }),
        ),
      ],
    });
    const createObjectURL = vi.fn(() => 'blob:harvestx-test');
    globalThis.URL.createObjectURL = createObjectURL;
    globalThis.URL.revokeObjectURL = vi.fn();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);

    renderPage();
    await screen.findByText('Receipt');
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));

    await waitFor(() => expect(open).toHaveBeenCalled());
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0][0];
    expect(blob).toBeInstanceOf(Blob);
    expect(await blob.text()).toBe(html);
    expect(open).toHaveBeenCalledWith('blob:harvestx-test', '_blank', 'noopener,noreferrer');
    // The page itself never holds the invoice's HTML.
    expect(screen.queryByText('SECRET-INVOICE-BODY')).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain('SECRET-INVOICE-BODY');
  });
});

describe('cancelling after payment', () => {
  it('asks for a reason, sends it, and is offered only on a paid order not yet delivered', async () => {
    login(ROLES.BUYER);
    let body;
    backend({
      handlers: [
        http.post('*/api/v1/orders/o1/cancellation-requests', async ({ request }) => {
          body = await request.json();
          return ok(
            {
              cancellation_request: { id: 'c1', status: 'pending' },
              order: paidOrder({ order_status: 'cancellation_requested' }),
            },
            201,
          );
        }),
      ],
    });
    renderPage();
    await screen.findByText('Order HX-1001');
    await userEvent.click(firstButton('Ask to cancel'));
    const dialog = await screen.findByRole('dialog');
    const send = within(dialog).getByRole('button', { name: 'Send request' });
    // A reason is required: nothing can be sent without it.
    expect(send).toBeDisabled();
    await userEvent.type(
      within(dialog).getByLabelText('Why do you want to cancel? (required)'),
      'Wrong crop',
    );
    await userEvent.click(send);
    await waitFor(() => expect(body).toEqual({ reason: 'Wrong crop' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows the pending state and hides every cancel action once requested', async () => {
    login(ROLES.BUYER);
    backend({ order: paidOrder({ order_status: 'cancellation_requested' }) });
    renderPage();
    expect(await screen.findByText('An administrator is deciding', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Cancellation requested', { selector: '[data-slot="alert-title"]' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ask to cancel' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
  });

  it('closes the dialog and refetches when the server says a request is already waiting', async () => {
    login(ROLES.BUYER);
    let orderReads = 0;
    backend({
      handlers: [
        http.get('*/api/v1/orders/o1', () => {
          orderReads += 1;
          return ok(paidOrder());
        }),
        http.post('*/api/v1/orders/o1/cancellation-requests', () =>
          fail(
            409,
            'CANCELLATION_ALREADY_REQUESTED',
            'A cancellation of this order is already waiting for a decision',
          ),
        ),
      ],
    });
    renderPage();
    await screen.findByText('Order HX-1001');
    await userEvent.click(firstButton('Ask to cancel'));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox'), 'Changed my mind');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(orderReads).toBeGreaterThan(1));
  });

  it('is open to the farmer too', async () => {
    login(ROLES.FARMER);
    backend({ order: { ...paidOrder(), my_role: 'farmer' } });
    renderPage();
    await screen.findByText('Order HX-1001');
    expect(firstButton('Ask to cancel')).toBeEnabled();
  });
});

describe('getOrderActions and showsPaymentRecords', () => {
  const order = (extra) => ({ ...paidOrder(), ...extra });

  it('offers the cancellation request on a paid, undelivered order', () => {
    expect(getOrderActions({ order: order() })).toContain(ORDER_ACTIONS.REQUEST_CANCELLATION);
  });

  it('does not offer it when already requested, delivered, unpaid or a payment is open', () => {
    const none = (extra, checkout) =>
      getOrderActions({ order: order(extra), checkout }).includes(ORDER_ACTIONS.REQUEST_CANCELLATION);
    expect(none({ order_status: 'cancellation_requested' })).toBe(false);
    expect(none({ delivery_status: 'delivered' })).toBe(false);
    expect(none({ payment_status: 'unpaid', order_status: 'awaiting_payment' })).toBe(false);
    expect(none({ payment_status: 'pending' })).toBe(false);
  });

  it('shows the payments section to the buyer once there is something to show, never to the farmer', () => {
    expect(showsPaymentRecords(order())).toBe(true);
    expect(showsPaymentRecords(order({ payment_status: 'unpaid', order_status: 'requested' }))).toBe(false);
    expect(showsPaymentRecords(order({ payment_status: 'unpaid', order_status: 'awaiting_payment' }))).toBe(true);
    expect(showsPaymentRecords(order({ my_role: 'farmer' }))).toBe(false);
  });
});
