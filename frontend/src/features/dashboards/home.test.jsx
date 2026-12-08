import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import i18n from '@/i18n';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import { useAuthStore } from '@/stores/authStore';
import { ROLES } from '@/lib/constants';
import RequireRole from '@/routes/RequireRole';
import GeneralHomePage from '@/features/dashboards/pages/GeneralHomePage';

function Where() {
  const { pathname } = useLocation();
  return <p data-testid="where">{pathname}</p>;
}

function renderHome() {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/home']}>
        <Routes>
          <Route element={<RequireRole roles={[ROLES.GENERAL_USER]} />}>
            <Route path="/home" element={<GeneralHomePage />} />
          </Route>
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const dashboard = (applications) =>
  http.get('*/api/v1/dashboards/general', () =>
    HttpResponse.json({ success: true, message: 'ok', payload: { profile: { full_name: 'Rahim' }, applications } }),
  );

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
});

describe('/home', () => {
  it('sends a farmer to the farmer home', () => {
    useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '1', role: ROLES.FARMER } });
    renderHome();
    expect(screen.getByTestId('where')).toHaveTextContent('/farmer');
  });

  it('shows a general user the welcome, the buttons and "no application yet"', async () => {
    useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '1', role: ROLES.GENERAL_USER } });
    server.use(dashboard([]));
    renderHome();
    expect(await screen.findByText('Welcome, Rahim')).toBeInTheDocument();
    expect(screen.getByText(/not applied yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse crops' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Apply' })).toBeInTheDocument();
  });

  it('shows the reason and a fix button when a correction is requested', async () => {
    useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '1', role: ROLES.GENERAL_USER } });
    server.use(
      dashboard([
        {
          id: 'a1',
          kind: 'farmer',
          status: 'correction_requested',
          decision_reason: 'Photo is blurry',
          submitted_at: '2026-12-01T05:00:00Z',
          decided_at: '2026-12-02T05:00:00Z',
        },
      ]),
    );
    renderHome();
    expect(await screen.findByText('Photo is blurry')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Fix and send again' })).toHaveAttribute('href', '/apply/farmer?resubmit=1');
  });
});
