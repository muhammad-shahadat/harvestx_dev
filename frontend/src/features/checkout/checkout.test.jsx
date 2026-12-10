import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import i18n from '@/i18n';
import bn from '@/i18n/bn.json';
import en from '@/i18n/en.json';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import { ROLES } from '@/lib/constants';
import { useAuthStore } from '@/stores/authStore';
import CheckoutPage from '@/features/checkout/pages/CheckoutPage';
import FakePaymentPage from '@/features/checkout/pages/FakePaymentPage';
import PaymentResultPage from '@/features/checkout/pages/PaymentResultPage';
import { savePaymentSession } from '@/features/checkout/paymentFlow';
import { OrderActionBar } from '@/features/orders/components/OrderActionPanel';

const ok = (payload, status = 200) =>
  HttpResponse.json({ success: true, message: 'ok', payload }, { status });
const fail = (status, code, message = 'failed') =>
  HttpResponse.json({ success: false, code, message, errors: [] }, { status });
const page = (items) => ({
  items,
  pagination: { page: 1, limit: 20, total: items.length, total_pages: 1 },
});

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

function renderAt(path) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/orders/:id/checkout" element={<CheckoutPage />} />
          <Route path="/payments/fake/:merchantRef" element={<FakePaymentPage />} />
          <Route path="/payments/result" element={<PaymentResultPage />} />
          <Route path="/orders" element={<p>The orders list</p>} />
          <Route path="/orders/:id" element={<p>The order page</p>} />
        </Routes>
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const policy = (version) => ({
  version,
  body_bn: `নীতি ${version}`,
  body_en: `Policy text ${version}`,
  effective_from: '2026-01-01T00:00:00Z',
});

const checkoutData = (extra = {}) => ({
  order_id: 'o1',
  order_number: 'HX-1001',
  order_status: 'awaiting_payment',
  payment_status: 'unpaid',
  snapshot_version: 4,
  enabled: true,
  blocked_reasons: [],
  payment_in_progress: false,
  payment_deadline_at: '2026-12-20T10:00:00Z',
  currency: 'BDT',
  item: {
    crop_id: 1,
    crop_name_bn: 'আলু',
    crop_name_en: 'Potato',
    variety: null,
    unit_code: 'kg',
    quantity: '120.000',
    unit_price: '45.00',
  },
  lines: [
    { code: 'subtotal', amount: '5400.00' },
    { code: 'delivery_charge', amount: '300.00' },
    { code: 'platform_charge', amount: '200.00' },
  ],
  total_payable: '5900.00',
  delivery: {
    address: { address_line: 'House 4', district_name_en: 'Dhaka', upazila_name_en: 'Savar' },
    requested_delivery_date: '2026-12-22',
    delivery_window_start: null,
    delivery_window_end: null,
    set_at: null,
  },
  policies: {},
  ...extra,
});

const payment = (extra = {}) => ({
  id: 'p1',
  order_id: 'o1',
  attempt_no: 1,
  gateway: 'fake',
  merchant_ref: 'HX-REF-1',
  amount: '5900.00',
  currency: 'BDT',
  status: 'initiated',
  ...extra,
});

const policies = { cancellation: policy(3), adjustment: policy(2), settlement: policy(5) };

function serveCheckout(data = checkoutData(), policyData = policies) {
  server.use(
    http.get('*/api/v1/orders/o1/checkout', () => ok(data)),
    http.get('*/api/v1/orders/o1/policies', () => ok(policyData)),
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  sessionStorage.clear();
  useAuthStore.setState({
    status: 'authenticated',
    accessToken: 't',
    user: { id: '1', role: ROLES.BUYER },
  });
  server.use(
    http.get('*/api/v1/units', () =>
      ok(page([{ id: 1, code: 'kg', name_bn: 'কেজি', name_en: 'kg', kg_equivalent: '1' }])),
    ),
  );
});

describe('checkout page', () => {
  it('shows the server numbers and keeps pay disabled until the box is ticked', async () => {
    serveCheckout();
    renderAt('/orders/o1/checkout');
    const payButton = await screen.findByRole('button', { name: /^Pay ৳5,900\.00$/ });
    expect(screen.getByText('৳5,400.00')).toBeInTheDocument();
    expect(screen.getByText('৳300.00')).toBeInTheDocument();
    expect(screen.getByText('৳200.00')).toBeInTheDocument();
    expect(screen.queryByText('Discount')).not.toBeInTheDocument();
    expect(payButton).toBeDisabled();

    await userEvent.click(screen.getByRole('checkbox'));
    expect(payButton).toBeEnabled();
    await userEvent.click(screen.getByRole('checkbox'));
    expect(payButton).toBeDisabled();
  });

  it('shows a discount line only when the server sends one', async () => {
    serveCheckout(
      checkoutData({
        lines: [
          { code: 'subtotal', amount: '5400.00' },
          { code: 'delivery_charge', amount: '300.00' },
          { code: 'platform_charge', amount: '200.00' },
          { code: 'discount', amount: '100.00', promotion: { id: 1, name: 'Winter offer' } },
        ],
      }),
    );
    renderAt('/orders/o1/checkout');
    expect(await screen.findByText(/Discount/)).toBeInTheDocument();
    expect(screen.getByText('৳100.00')).toBeInTheDocument();
  });

  it('sends no amount, keeps the button off while the request runs, then goes to the same-origin page', async () => {
    serveCheckout();
    let body;
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    server.use(
      http.post('*/api/v1/orders/o1/payments', async ({ request }) => {
        body = await request.json();
        await gate;
        return ok(
          {
            payment: payment(),
            redirect_url: `${window.location.origin}/payments/fake/HX-REF-1`,
            resumed: false,
          },
          201,
        );
      }),
    );
    renderAt('/orders/o1/checkout');
    const payButton = await screen.findByRole('button', { name: /^Pay / });
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(payButton);

    await waitFor(() => expect(body).toBeDefined());
    expect(body).toEqual({ snapshot_version: 4, policy_versions: { cancellation: 3, adjustment: 2 } });
    expect(Object.keys(body)).not.toContain('amount');
    expect(screen.getByRole('button', { name: /^Pay / })).toBeDisabled();

    release();
    await waitFor(() =>
      expect(screen.getByTestId('where')).toHaveTextContent('/payments/fake/HX-REF-1'),
    );
    expect(JSON.parse(sessionStorage.getItem('payment:HX-REF-1'))).toEqual({
      merchant_ref: 'HX-REF-1',
      amount: '5900.00',
      currency: 'BDT',
      order_id: 'o1',
      order_number: 'HX-1001',
    });
  });

  it('treats a 200 that resumed an attempt like a new one', async () => {
    serveCheckout(checkoutData({ payment_in_progress: true }));
    server.use(
      http.post('*/api/v1/orders/o1/payments', () =>
        ok({
          payment: payment(),
          redirect_url: `${window.location.origin}/payments/fake/HX-REF-1`,
          resumed: true,
        }),
      ),
    );
    renderAt('/orders/o1/checkout');
    const button = await screen.findByRole('button', { name: 'Continue payment' });
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(button);
    await waitFor(() =>
      expect(screen.getByTestId('where')).toHaveTextContent('/payments/fake/HX-REF-1'),
    );
    expect(sessionStorage.getItem('payment:HX-REF-1')).not.toBeNull();
  });

  it('lists the reasons and shows no pay button when checkout is blocked', async () => {
    serveCheckout(
      checkoutData({
        enabled: false,
        total_payable: null,
        lines: [
          { code: 'subtotal', amount: '5400.00' },
          { code: 'delivery_charge', amount: null },
          { code: 'platform_charge', amount: '200.00' },
        ],
        blocked_reasons: [
          { code: 'DELIVERY_PLAN_PENDING', message: 'plan' },
          { code: 'SOMETHING_NEW', message: 'A reason from the server' },
        ],
      }),
    );
    renderAt('/orders/o1/checkout');
    expect(await screen.findByText(/delivery charge and schedule are not set yet/i)).toBeInTheDocument();
    expect(screen.getByText('A reason from the server')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /pay/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('asks for a new tick when the policies changed', async () => {
    serveCheckout();
    server.use(
      http.post('*/api/v1/orders/o1/payments', () =>
        fail(409, 'POLICY_VERSION_MISMATCH', 'The policies changed'),
      ),
    );
    renderAt('/orders/o1/checkout');
    await screen.findByRole('button', { name: /^Pay / });
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: /^Pay / }));

    expect(await screen.findByText(/policies changed\. Read them again/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('checkbox')).not.toBeChecked());
    expect(screen.getByRole('button', { name: /^Pay / })).toBeDisabled();
  });

  it('hides the pay button when payments are switched off', async () => {
    serveCheckout();
    server.use(
      http.post('*/api/v1/orders/o1/payments', () => fail(503, 'PAYMENT_GATEWAY_OFF', 'off')),
    );
    renderAt('/orders/o1/checkout');
    await screen.findByRole('button', { name: /^Pay / });
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: /^Pay / }));
    expect(await screen.findByText('Payments are not available now. Try again later.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Pay / })).not.toBeInTheDocument();
  });
});

describe('secure payment page', () => {
  const entry = {
    merchant_ref: 'HX-REF-1',
    amount: '5900.00',
    currency: 'BDT',
    order_id: 'o1',
    order_number: 'HX-1001',
  };

  it('shows the amount and order from the saved entry and pays with outcome success', async () => {
    savePaymentSession(entry);
    let body;
    server.use(
      http.post('*/api/v1/fake-gateway/sessions/HX-REF-1/complete', async ({ request }) => {
        body = await request.json();
        return ok({ merchant_ref: 'HX-REF-1', status: 'succeeded', changed: true });
      }),
    );
    renderAt('/payments/fake/HX-REF-1');
    expect(screen.getByText('HarvestX Secure Payment')).toBeInTheDocument();
    expect(screen.getByText('HX-1001')).toBeInTheDocument();
    expect(screen.getByText('৳5,900.00')).toBeInTheDocument();
    expect(screen.getByText('Mobile wallet')).toBeInTheDocument();
    expect(screen.getByText('Card')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Pay now' }));
    await waitFor(() =>
      expect(screen.getByTestId('where')).toHaveTextContent(
        '/payments/result?order=o1&ref=HX-REF-1',
      ),
    );
    expect(body).toEqual({ outcome: 'success' });
  });

  it('cancel sends outcome cancelled', async () => {
    savePaymentSession(entry);
    let body;
    server.use(
      http.post('*/api/v1/fake-gateway/sessions/HX-REF-1/complete', async ({ request }) => {
        body = await request.json();
        return ok({ merchant_ref: 'HX-REF-1', status: 'cancelled', changed: true });
      }),
    );
    renderAt('/payments/fake/HX-REF-1');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/payments/result'));
    expect(body).toEqual({ outcome: 'cancelled' });
  });

  it('works without the saved entry: no amount or order lines, and the buyer is sent to the orders list', async () => {
    server.use(
      http.post('*/api/v1/fake-gateway/sessions/HX-REF-9/complete', () =>
        ok({ merchant_ref: 'HX-REF-9', status: 'succeeded', changed: true }),
      ),
    );
    renderAt('/payments/fake/HX-REF-9');
    expect(screen.getByText('HarvestX Secure Payment')).toBeInTheDocument();
    expect(screen.queryByText('Amount')).not.toBeInTheDocument();
    expect(screen.queryByText('Order')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Pay now' }));
    expect(await screen.findByText('The orders list')).toBeInTheDocument();
  });

  it('turns both buttons off while the request runs', async () => {
    savePaymentSession(entry);
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    server.use(
      http.post('*/api/v1/fake-gateway/sessions/HX-REF-1/complete', async () => {
        await gate;
        return ok({ merchant_ref: 'HX-REF-1', status: 'succeeded', changed: true });
      }),
    );
    renderAt('/payments/fake/HX-REF-1');
    await userEvent.click(screen.getByRole('button', { name: 'Pay now' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Pay now' })).toBeDisabled();
    release();
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/payments/result'));
  });
});

describe('payment result page', () => {
  const url = '/payments/result?order=o1&ref=HX-REF-1';

  function serveVerify(answer, { status = 200, calls } = {}) {
    server.use(
      http.get('*/api/v1/orders/o1/payments', () => ok(page([payment()]))),
      http.post('*/api/v1/payments/p1/verify', () => {
        if (calls) calls.count += 1;
        return answer instanceof Response ? answer : ok(answer, status);
      }),
    );
  }
  const verified = (outcome, paymentStatus, extra = {}) => ({
    outcome,
    payment: payment(),
    order: {
      id: 'o1',
      order_number: 'HX-1001',
      order_status: paymentStatus === 'paid' ? 'confirmed' : 'awaiting_payment',
      payment_status: paymentStatus,
    },
    redirect_url: null,
    ...extra,
  });

  it('applied: the order is confirmed, verify is asked once and the saved entry goes', async () => {
    sessionStorage.setItem('payment:HX-REF-1', '{}');
    const calls = { count: 0 };
    serveVerify(verified('applied', 'paid'), { calls });
    renderAt(url);
    expect(await screen.findByText('Payment received')).toBeInTheDocument();
    expect(screen.getByText(/Order HX-1001 is confirmed/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View the order' })).toHaveAttribute('href', '/orders/o1');
    await waitFor(() => expect(sessionStorage.getItem('payment:HX-REF-1')).toBeNull());
    expect(calls.count).toBe(1);
  });

  it('pending: offers Check again and Continue payment, and keeps the saved entry', async () => {
    sessionStorage.setItem('payment:HX-REF-1', '{}');
    serveVerify(
      verified('pending', 'pending', {
        redirect_url: `${window.location.origin}/payments/fake/HX-REF-1`,
      }),
    );
    renderAt(url);
    expect(await screen.findByText('Payment not finished yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continue payment' }));
    await waitFor(() =>
      expect(screen.getByTestId('where')).toHaveTextContent('/payments/fake/HX-REF-1'),
    );
    expect(sessionStorage.getItem('payment:HX-REF-1')).toBe('{}');
  });

  it('pending then Check again asks the server again', async () => {
    const calls = { count: 0 };
    serveVerify(verified('pending', 'pending'), { calls });
    renderAt(url);
    await userEvent.click(await screen.findByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(calls.count).toBe(2));
  });

  it('closed: says it was not completed and links back to the checkout', async () => {
    serveVerify(verified('closed', 'unpaid'));
    renderAt(url);
    expect(await screen.findByText('Payment was not completed')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute(
      'href',
      '/orders/o1/checkout',
    );
  });

  it('late: says it will be reviewed or refunded', async () => {
    serveVerify(verified('late', 'unpaid'));
    renderAt(url);
    expect(await screen.findByText('Payment arrived late')).toBeInTheDocument();
    expect(screen.getByText(/review it or refund it/)).toBeInTheDocument();
  });

  it('409 PAYMENT_MISMATCH: shows the "we are checking" state', async () => {
    serveVerify(fail(409, 'PAYMENT_MISMATCH', 'mismatch'));
    renderAt(url);
    expect(await screen.findByText('We are checking your payment')).toBeInTheDocument();
    expect(screen.getByText(/amount did not match/i)).toBeInTheDocument();
  });

  it('says so when the reference is not among the order payments', async () => {
    server.use(http.get('*/api/v1/orders/o1/payments', () => ok(page([]))));
    renderAt(url);
    expect(await screen.findByText(/could not find this payment/i)).toBeInTheDocument();
  });
});

describe('order panel', () => {
  it('Pay now is a link to the checkout page', () => {
    render(
      <MemoryRouter>
        <OrderActionBar actions={['pay']} suspended={false} onAction={() => {}} orderId="o1" />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Pay now' })).toHaveAttribute('href', '/orders/o1/checkout');
  });
});

describe('texts of the payment pages', () => {
  const banned = /\b(test|testing|placeholder|lorem|dummy|fake|sandbox|demo|mock)\b|টেস্ট|পরীক্ষামূলক|ডামি|ডেমো/i;
  const strings = (value) =>
    typeof value === 'string' ? [value] : Object.values(value).flatMap(strings);

  it.each([
    ['English', en],
    ['Bengali', bn],
  ])('%s texts have no placeholder or test wording', (_name, texts) => {
    const all = [
      ...strings(texts.checkout),
      ...strings(texts.payGateway),
      ...strings(texts.payResult),
      ...strings(texts.orders.actions.pay),
    ];
    expect(all.length).toBeGreaterThan(30);
    expect(all.filter((text) => banned.test(text))).toEqual([]);
  });

  it('Bengali and English have the same keys', () => {
    const keys = (value, prefix = '') =>
      Object.entries(value).flatMap(([k, v]) =>
        typeof v === 'string' ? [prefix + k] : keys(v, `${prefix}${k}.`),
      );
    for (const section of ['checkout', 'payGateway', 'payResult']) {
      expect(keys(bn[section]).sort()).toEqual(keys(en[section]).sort());
    }
    expect(keys(bn.orders.actions.pay)).toEqual(keys(en.orders.actions.pay));
  });
});
