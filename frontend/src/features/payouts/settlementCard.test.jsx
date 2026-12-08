import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import i18n from '@/i18n';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import { TooltipProvider } from '@/components/ui/tooltip';
import SettlementCard from '@/features/payouts/components/SettlementCard';

const ok = (payload) => HttpResponse.json({ success: true, message: 'ok', payload });
const order = { id: 'o1', my_role: 'farmer', acceptance_status: 'pending' };
const unit = { name_bn: 'কেজি', name_en: 'kg' };

const settlement = (extra = {}) => ({
  id: 's1',
  order_id: 'o1',
  order_number: 'HX-1001',
  version: 1,
  quantity_basis: 'accepted',
  quantity: '120.000',
  unit_price: '45.00',
  product_value: '5400.00',
  commission_rate: '0.0500',
  commission_amount: '270.00',
  refunds_deducted: '0.00',
  adjustments_deducted: '100.00',
  net_payable: '5030.00',
  eligibility: 'eligible',
  hold_reason: null,
  paid_total: '0.00',
  in_progress_total: '0.00',
  outstanding: '5030.00',
  payouts: [],
  ...extra,
});

function renderCard(theOrder = order) {
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <SettlementCard order={theOrder} unit={unit} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
});

describe('the farmer settlement card', () => {
  it('shows what the server computed and says delivery and platform charges are not taken', async () => {
    server.use(http.get('*/api/v1/orders/o1/settlement', () => ok(settlement())));
    renderCard();

    expect(await screen.findByText('Net payable to you')).toBeInTheDocument();
    // The net payable, and the same amount still to pay.
    expect(screen.getAllByText('৳5,030.00')).toHaveLength(2);
    expect(screen.getByText('৳5,400.00')).toBeInTheDocument();
    expect(screen.getByText('HarvestX commission (5%)')).toBeInTheDocument();
    expect(screen.getByText('৳270.00')).toBeInTheDocument();
    expect(screen.getByText('Ready for payout')).toBeInTheDocument();
    expect(screen.getByText(/delivery and platform charges/i)).toBeInTheDocument();
    expect(screen.queryByText('Your payment is on hold')).not.toBeInTheDocument();
  });

  it('shows the reason a held settlement is held', async () => {
    server.use(
      http.get('*/api/v1/orders/o1/settlement', () =>
        ok(settlement({ eligibility: 'held', hold_reason: 'open_complaint' })),
      ),
    );
    renderCard();

    const alert = await screen.findByRole('status');
    expect(within(alert).getByText('Your payment is on hold')).toBeInTheDocument();
    expect(within(alert).getByText(/problem reported by the buyer is still open/i)).toBeInTheDocument();
    expect(screen.getByText('On hold')).toBeInTheDocument();
  });

  it('falls back to a general line for a hold reason it does not know', async () => {
    server.use(
      http.get('*/api/v1/orders/o1/settlement', () =>
        ok(settlement({ eligibility: 'held', hold_reason: 'something_new' })),
      ),
    );
    renderCard();
    expect(await screen.findByText(/our team is checking this order/i)).toBeInTheDocument();
  });

  it('lists the payouts made so far', async () => {
    server.use(
      http.get('*/api/v1/orders/o1/settlement', () =>
        ok(
          settlement({
            paid_total: '2000.00',
            outstanding: '3030.00',
            payouts: [
              { id: 'p1', status: 'paid', amount: '2000.00', channel: 'bkash', paid_on: '2030-01-12', created_at: '2030-01-12T05:00:00Z' },
            ],
          }),
        ),
      ),
    );
    renderCard();
    expect(await screen.findByText('Payouts so far')).toBeInTheDocument();
    expect(screen.getAllByText('৳2,000.00')).toHaveLength(2);
    expect(screen.getByText('Paid', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('bkash')).toBeInTheDocument();
  });

  it('says what it waits for when no statement exists yet (404 is not an error)', async () => {
    server.use(
      http.get('*/api/v1/orders/o1/settlement', () =>
        HttpResponse.json(
          { success: false, code: 'SETTLEMENT_NOT_FOUND', message: 'Settlement not found', errors: [] },
          { status: 404 },
        ),
      ),
    );
    renderCard({ ...order, acceptance_status: 'complained' });
    expect(await screen.findByText(/when our team has decided/i)).toBeInTheDocument();
    expect(screen.queryByText('Try again')).not.toBeInTheDocument();
  });
});
