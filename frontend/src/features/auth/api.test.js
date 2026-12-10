import { beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/setup';
import { bootstrapSession } from '@/features/auth/api';
import { queryClient } from '@/lib/queryClient';
import { setNavigator } from '@/lib/session';
import { useAuthStore } from '@/stores/authStore';

const ok = (payload) => HttpResponse.json({ success: true, message: 'ok', payload });
const session = { access_token: 'fresh', token_type: 'Bearer', expires_in: 900, user: { id: '1', role: 'buyer' } };

let navigate;
beforeEach(() => {
  navigate = vi.fn();
  setNavigator(navigate);
  queryClient.clear();
  useAuthStore.setState({ status: 'loading', accessToken: null, user: null, error: null });
});

describe('bootstrapSession', () => {
  it('refreshes then loads /users/me and ends authenticated', async () => {
    server.use(
      http.post('*/api/v1/auth/refresh', () => ok(session)),
      http.get('*/api/v1/users/me', ({ request }) =>
        request.headers.get('authorization') === 'Bearer fresh' ? ok({ id: '1', permissions: [] }) : HttpResponse.error(),
      ),
    );
    await bootstrapSession();
    expect(useAuthStore.getState()).toMatchObject({ status: 'authenticated', accessToken: 'fresh' });
  });

  it('a 401 from refresh ends anonymous without a redirect', async () => {
    server.use(
      http.post('*/api/v1/auth/refresh', () =>
        HttpResponse.json({ success: false, code: 'INVALID_REFRESH_TOKEN', message: 'Log in again', errors: [] }, { status: 401 }),
      ),
    );
    await bootstrapSession();
    expect(useAuthStore.getState().status).toBe('anonymous');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('a network error ends unreachable and clears nothing', async () => {
    useAuthStore.setState({ accessToken: 'stored', user: { id: '1' } });
    server.use(http.post('*/api/v1/auth/refresh', () => HttpResponse.error()));
    await bootstrapSession();
    expect(useAuthStore.getState()).toMatchObject({ status: 'unreachable', accessToken: 'stored', user: { id: '1' } });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('a 5xx from refresh ends unreachable; Retry runs it again and recovers', async () => {
    server.use(http.post('*/api/v1/auth/refresh', () => HttpResponse.json({ success: false, code: 'INTERNAL_ERROR', message: 'x', errors: [] }, { status: 500 })));
    await bootstrapSession();
    expect(useAuthStore.getState().status).toBe('unreachable');
    server.use(
      http.post('*/api/v1/auth/refresh', () => ok(session)),
      http.get('*/api/v1/users/me', () => ok({ id: '1' })),
    );
    await bootstrapSession();
    expect(useAuthStore.getState().status).toBe('authenticated');
  });
});
