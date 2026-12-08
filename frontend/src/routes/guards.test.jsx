import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import i18n from '@/i18n';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import { useAuthStore } from '@/stores/authStore';
import { PERMISSIONS, ROLES } from '@/lib/constants';
import { homePathForRole } from '@/lib/roleHome';
import RequireAuth from '@/routes/RequireAuth';
import RequireRole from '@/routes/RequireRole';
import RequirePermission from '@/routes/RequirePermission';
import RedirectByRole from '@/routes/RedirectByRole';

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

function renderAt(path, tree) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          {tree}
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const signIn = (role) =>
  useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '1', role, full_name: 'A' } });

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  useAuthStore.setState({ status: 'anonymous', accessToken: null, user: null, error: null });
});

describe('RequireAuth', () => {
  const tree = (
    <Route element={<RequireAuth />}>
      <Route path="/secret" element={<p>secret page</p>} />
    </Route>
  );

  it('sends an anonymous user to /login with the page in next', () => {
    renderAt('/secret?x=1', tree);
    expect(screen.getByTestId('where')).toHaveTextContent('/login?next=%2Fsecret%3Fx%3D1');
  });

  it('shows a spinner while the session loads', () => {
    useAuthStore.setState({ status: 'loading' });
    renderAt('/secret', tree);
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByText('secret page')).not.toBeInTheDocument();
  });

  it('shows the unreachable screen with a retry button', () => {
    useAuthStore.setState({ status: 'unreachable' });
    renderAt('/secret', tree);
    expect(screen.getByText(i18n.t('errors.serverUnreachable'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: i18n.t('common.retry') })).toBeInTheDocument();
  });

  it('lets a signed-in user through', () => {
    signIn(ROLES.BUYER);
    renderAt('/secret', tree);
    expect(screen.getByText('secret page')).toBeInTheDocument();
  });
});

describe('RequireRole', () => {
  const tree = (
    <>
      <Route element={<RequireRole roles={[ROLES.FARMER]} />}>
        <Route path="/farmer" element={<p>farmer page</p>} />
      </Route>
      <Route path="/buyer" element={<Where />} />
    </>
  );

  it('lets the right role in', () => {
    signIn(ROLES.FARMER);
    renderAt('/farmer', tree);
    expect(screen.getByText('farmer page')).toBeInTheDocument();
  });

  it('sends the wrong role to the home of its own role', () => {
    signIn(ROLES.BUYER);
    renderAt('/farmer', tree);
    expect(screen.getByTestId('where')).toHaveTextContent('/buyer');
  });
});

describe('RequirePermission', () => {
  const tree = (
    <Route element={<RequirePermission permission={PERMISSIONS.REFUNDS} />}>
      <Route path="/refunds" element={<p>refunds page</p>} />
    </Route>
  );
  const meWith = (permissions) =>
    server.use(
      http.get('*/api/v1/users/me', () =>
        HttpResponse.json({ success: true, message: 'ok', payload: { id: '1', permissions } }),
      ),
    );

  it('shows the page when the permission is held', async () => {
    meWith([PERMISSIONS.REFUNDS]);
    signIn(ROLES.ADMIN);
    renderAt('/refunds', tree);
    expect(await screen.findByText('refunds page')).toBeInTheDocument();
  });

  it('shows the no-permission state when it is missing', async () => {
    meWith([PERMISSIONS.PAYOUTS]);
    signIn(ROLES.ADMIN);
    renderAt('/refunds', tree);
    expect(await screen.findByText(i18n.t('errors.forbiddenTitle'))).toBeInTheDocument();
    expect(screen.queryByText('refunds page')).not.toBeInTheDocument();
  });
});

describe('RedirectByRole', () => {
  it.each([
    [ROLES.GENERAL_USER, '/home'],
    [ROLES.FARMER, '/farmer'],
    [ROLES.BUYER, '/buyer'],
    [ROLES.ADMIN, '/admin'],
    [ROLES.LOGISTICS_OPERATOR, '/logistics'],
  ])('%s goes to %s', (role, path) => {
    expect(homePathForRole(role)).toBe(path);
    signIn(role);
    renderAt('/', <Route path="/" element={<RedirectByRole />} />);
    // The component navigates to the path; the catch-all route prints it.
    expect(screen.getByTestId('where')).toHaveTextContent(path);
  });
});
