import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import i18n from '@/i18n';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import PayoutMethodPage from '@/features/payouts/pages/PayoutMethodPage';

const method = {
  id: '1', kind: 'mfs', provider: 'bKash', account_name: 'Karim', account_last4: '5678', branch: null,
  routing_number: null, status: 'pending_verification', verified_at: null,
};
const ok = (payload, status = 200) => HttpResponse.json({ success: true, message: 'ok', payload }, { status });

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
});

describe('/farmer/payout-method', () => {
  it('shows the last 4 digits only and never puts the number back after a submit', async () => {
    let body;
    server.use(
      http.get('*/api/v1/farmers/me/payout-method', () => ok(method)),
      http.post('*/api/v1/farmers/me/payout-method', async ({ request }) => {
        body = await request.json();
        return ok(method, 201);
      }),
    );
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <PayoutMethodPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('•••• 5678')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Wallet provider'), 'bKash');
    await user.type(screen.getByLabelText('Account holder name'), 'Karim');
    const number = screen.getByLabelText('Account number');
    await user.type(number, '01712345678');
    await user.click(screen.getByRole('button', { name: 'Send for verification' }));

    await waitFor(() => expect(body).toEqual({ kind: 'mfs', provider: 'bKash', account_name: 'Karim', account_number: '01712345678' }));
    await waitFor(() => expect(screen.getByLabelText('Account number')).toHaveValue(''));
    expect(screen.queryByText(/01712345678/)).not.toBeInTheDocument();
  });

  it('says so when no account was added yet', async () => {
    server.use(
      http.get('*/api/v1/farmers/me/payout-method', () =>
        HttpResponse.json({ success: false, code: 'PAYOUT_METHOD_NOT_FOUND', message: 'none', errors: [] }, { status: 404 }),
      ),
    );
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <PayoutMethodPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('You have not added a payout account yet.')).toBeInTheDocument();
  });
});
