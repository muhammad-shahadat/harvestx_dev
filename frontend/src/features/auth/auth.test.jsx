import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import i18n from '@/i18n';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import { setNavigator } from '@/lib/session';
import { useAuthStore } from '@/stores/authStore';
import { logout } from '@/features/auth/api';
import LoginPage from '@/features/auth/pages/LoginPage';
import RegisterPage from '@/features/auth/pages/RegisterPage';

// These tests do not render Google's button, whatever VITE_GOOGLE_CLIENT_ID is in the local .env.
vi.mock('@/features/auth/googleEnabled', () => ({ GOOGLE_ENABLED: false }));

const postMessage = vi.fn();
vi.stubGlobal(
  'BroadcastChannel',
  class {
    postMessage = postMessage;
    close() {}
  },
);

const ok = (payload) => HttpResponse.json({ success: true, message: 'ok', payload });
const fail = (status, code, message = 'x', errors = []) =>
  HttpResponse.json({ success: false, code, message, errors }, { status });
const session = {
  access_token: 'tok',
  token_type: 'Bearer',
  expires_in: 900,
  user: { id: '1', email: 'a@b.co', full_name: 'A B', role: 'buyer', account_status: 'active', preferred_language: 'en' },
};

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

function renderAt(path) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function fillLogin(user, email = 'a@b.co', password = 'secret123') {
  await user.click(screen.getByLabelText('Email'));
  await user.paste(email);
  await user.click(screen.getByLabelText('Password'));
  await user.paste(password);
  await user.click(screen.getByRole('button', { name: 'Log in' }));
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  postMessage.mockClear();
  useAuthStore.setState({ status: 'anonymous', accessToken: null, user: null, error: null });
});

describe('login form', () => {
  it('validates before sending anything', async () => {
    const user = userEvent.setup();
    renderAt('/login');
    await user.click(screen.getByLabelText('Email'));
    await user.paste('nope');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('Enter a valid email')).toBeInTheDocument();
    expect(screen.getByText('Fill in this field')).toBeInTheDocument();
  });

  it.each([
    [401, 'INVALID_CREDENTIALS', 'The email or password is wrong.'],
    [403, 'EMAIL_NOT_VERIFIED', 'Verify your email address before logging in.'],
    [403, 'ACCOUNT_BANNED', 'This account is banned.'],
    [403, 'ACCOUNT_DEACTIVATED', 'This account is deactivated.'],
    [409, 'GOOGLE_ACCOUNT_MISMATCH', 'This email is linked to a different Google account.'],
    [429, 'RATE_LIMITED', 'Too many tries, wait a moment.'],
  ])('shows the message for %i %s', async (status, code, text) => {
    server.use(http.post('*/api/v1/auth/login', () => fail(status, code, 'server text')));
    const user = userEvent.setup();
    renderAt('/login');
    await fillLogin(user);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('offers a resend form when the email is not verified', async () => {
    server.use(http.post('*/api/v1/auth/login', () => fail(403, 'EMAIL_NOT_VERIFIED')));
    const user = userEvent.setup();
    renderAt('/login');
    await fillLogin(user);
    expect(await screen.findByRole('button', { name: 'Send the link again' })).toBeInTheDocument();
  });

  it('loads /users/me after login and goes to `next`', async () => {
    server.use(
      http.post('*/api/v1/auth/login', () => ok(session)),
      http.get('*/api/v1/users/me', ({ request }) =>
        request.headers.get('authorization') === 'Bearer tok' ? ok({ id: '1', permissions: [] }) : fail(401, 'UNAUTHENTICATED'),
      ),
    );
    const user = userEvent.setup();
    renderAt('/login?next=%2Forders%3Fpage%3D2');
    await fillLogin(user);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/orders?page=2'));
    expect(useAuthStore.getState()).toMatchObject({ status: 'authenticated', accessToken: 'tok' });
  });

  it('ignores a `next` that leaves the site and goes to the role home', async () => {
    server.use(
      http.post('*/api/v1/auth/login', () => ok(session)),
      http.get('*/api/v1/users/me', () => ok({ id: '1', permissions: [] })),
    );
    const user = userEvent.setup();
    renderAt('/login?next=%2F%2Fevil.com');
    await fillLogin(user);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/buyer'));
  });
});

describe('register', () => {
  it('shows the check-your-email screen on success', async () => {
    let body;
    server.use(
      http.post('*/api/v1/auth/register', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ success: true, message: 'ok' }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderAt('/register');
    await user.click(screen.getByLabelText('Full name'));
    await user.paste('Rahim Uddin');
    await user.click(screen.getByLabelText('Email'));
    await user.paste('rahim@example.com');
    await user.click(screen.getByLabelText('Mobile number'));
    await user.paste('01712345678');
    await user.click(screen.getByLabelText('Password'));
    await user.paste('abcd1234');
    await user.click(screen.getByLabelText('Confirm password'));
    await user.paste('abcd1234');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Check your email')).toBeInTheDocument();
    expect(body).toEqual({
      full_name: 'Rahim Uddin',
      email: 'rahim@example.com',
      mobile_number: '01712345678',
      password: 'abcd1234',
      preferred_language: 'en',
    });
  });

  it('blocks submit until the terms are ticked', async () => {
    const user = userEvent.setup();
    renderAt('/register');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Tick this box to continue')).toBeInTheDocument();
  });
});

describe('logout', () => {
  it('clears the store and the query cache, broadcasts, and goes to /login', async () => {
    const navigate = vi.fn();
    setNavigator(navigate);
    useAuthStore.setState({ status: 'authenticated', accessToken: 'tok', user: session.user });
    queryClient.setQueryData(['orders', 'list'], [1]);
    let called = false;
    server.use(http.post('*/api/v1/auth/logout', () => ((called = true), HttpResponse.json({ success: true, message: 'ok' }))));

    await logout();

    expect(called).toBe(true);
    expect(useAuthStore.getState()).toMatchObject({ status: 'anonymous', accessToken: null, user: null });
    expect(queryClient.getQueryData(['orders', 'list'])).toBeUndefined();
    expect(postMessage).toHaveBeenCalledWith({ type: 'logout' });
    expect(navigate).toHaveBeenCalledWith('/login');
  });
});
