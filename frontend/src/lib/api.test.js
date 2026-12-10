import { beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/setup';
import { api } from '@/lib/api';
import { ApiError } from '@/lib/errors';
import { queryClient } from '@/lib/queryClient';
import { setNavigator } from '@/lib/session';
import { useAuthStore } from '@/stores/authStore';

const ok = (payload) => HttpResponse.json({ success: true, message: 'ok', payload });
const fail = (status, code, extra = {}) =>
  HttpResponse.json({ success: false, code, message: `msg ${code}`, errors: [], ...extra }, { status });
const session = (token) => ({ access_token: token, token_type: 'Bearer', expires_in: 900, user: { id: '1', role: 'buyer' } });

let navigate;
beforeEach(() => {
  navigate = vi.fn();
  setNavigator(navigate);
  queryClient.clear();
  useAuthStore.setState({ status: 'authenticated', accessToken: 'old', user: { id: '1' }, error: null });
});

describe('api client', () => {
  it('unwraps the payload and sends the bearer token', async () => {
    let auth;
    server.use(
      http.get('*/api/v1/things', ({ request }) => {
        auth = request.headers.get('authorization');
        return ok({ items: [1] });
      }),
    );
    await expect(api.get('/things')).resolves.toEqual({ items: [1] });
    expect(auth).toBe('Bearer old');
  });

  it('turns the error body into an ApiError', async () => {
    server.use(
      http.post('*/api/v1/things', () =>
        fail(422, 'VALIDATION_FAILED', { errors: [{ field: 'name', message: 'Required' }] }),
      ),
    );
    const err = await api.post('/things', {}).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 422, code: 'VALIDATION_FAILED', errors: [{ field: 'name', message: 'Required' }] });
  });

  it('turns a network failure into status 0 NETWORK_ERROR', async () => {
    server.use(http.get('*/api/v1/things', () => HttpResponse.error()));
    const err = await api.get('/things').catch((e) => e);
    expect(err).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('shares one refresh between parallel UNAUTHENTICATED 401s and retries both', async () => {
    let refreshes = 0;
    server.use(
      http.post('*/api/v1/auth/refresh', async () => {
        refreshes += 1;
        await new Promise((r) => setTimeout(r, 20));
        return ok(session('new'));
      }),
      http.get('*/api/v1/a', ({ request }) =>
        request.headers.get('authorization') === 'Bearer new' ? ok('A') : fail(401, 'UNAUTHENTICATED'),
      ),
      http.get('*/api/v1/b', ({ request }) =>
        request.headers.get('authorization') === 'Bearer new' ? ok('B') : fail(401, 'UNAUTHENTICATED'),
      ),
    );
    await expect(Promise.all([api.get('/a'), api.get('/b')])).resolves.toEqual(['A', 'B']);
    expect(refreshes).toBe(1);
    expect(useAuthStore.getState().accessToken).toBe('new');
  });

  it('does not refresh for INVALID_CREDENTIALS from /auth/login', async () => {
    let refreshes = 0;
    server.use(
      http.post('*/api/v1/auth/refresh', () => {
        refreshes += 1;
        return ok(session('new'));
      }),
      http.post('*/api/v1/auth/login', () => fail(401, 'INVALID_CREDENTIALS')),
    );
    const err = await api.post('/auth/login', {}).catch((e) => e);
    expect(err).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    expect(refreshes).toBe(0);
  });

  it('retries a request only once', async () => {
    let calls = 0;
    server.use(
      http.post('*/api/v1/auth/refresh', () => ok(session('new'))),
      http.get('*/api/v1/a', () => {
        calls += 1;
        return fail(401, 'UNAUTHENTICATED');
      }),
    );
    await expect(api.get('/a')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(calls).toBe(2);
  });

  it('clears the session once, without a loop, when refresh answers INVALID_REFRESH_TOKEN', async () => {
    let refreshes = 0;
    server.use(
      http.post('*/api/v1/auth/refresh', () => {
        refreshes += 1;
        return fail(401, 'INVALID_REFRESH_TOKEN');
      }),
      http.get('*/api/v1/a', () => fail(401, 'UNAUTHENTICATED')),
      http.get('*/api/v1/b', () => fail(401, 'UNAUTHENTICATED')),
    );
    await Promise.allSettled([api.get('/a'), api.get('/b')]);
    await api.get('/a').catch(() => {});
    expect(refreshes).toBe(1);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState()).toMatchObject({ status: 'anonymous', accessToken: null });
  });

  it('keeps the session when refresh fails on the network', async () => {
    server.use(
      http.post('*/api/v1/auth/refresh', () => HttpResponse.error()),
      http.get('*/api/v1/a', () => fail(401, 'UNAUTHENTICATED')),
    );
    const err = await api.get('/a').catch((e) => e);
    expect(err).toMatchObject({ status: 0 });
    expect(navigate).not.toHaveBeenCalled();
    expect(useAuthStore.getState()).toMatchObject({ status: 'authenticated', accessToken: 'old' });
  });

  it('keeps the session when refresh answers 5xx', async () => {
    server.use(
      http.post('*/api/v1/auth/refresh', () => fail(503, 'SERVICE_UNAVAILABLE')),
      http.get('*/api/v1/a', () => fail(401, 'UNAUTHENTICATED')),
    );
    await expect(api.get('/a')).rejects.toMatchObject({ status: 503 });
    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it('does not retry a 404', async () => {
    let calls = 0;
    server.use(
      http.get('*/api/v1/missing', () => {
        calls += 1;
        return fail(404, 'ORDER_NOT_FOUND');
      }),
    );
    await expect(
      queryClient.fetchQuery({ queryKey: ['x'], queryFn: () => api.get('/missing') }),
    ).rejects.toMatchObject({ status: 404 });
    expect(calls).toBe(1);
  });
});

describe('query retry rule', () => {
  const retry = queryClient.getDefaultOptions().queries.retry;
  it('retries network errors and 5xx at most twice, never 4xx', () => {
    expect(retry(0, new ApiError({ status: 0 }))).toBe(true);
    expect(retry(1, new ApiError({ status: 500 }))).toBe(true);
    expect(retry(2, new ApiError({ status: 500 }))).toBe(false);
    expect(retry(0, new ApiError({ status: 404 }))).toBe(false);
    expect(retry(0, new ApiError({ status: 422 }))).toBe(false);
    expect(queryClient.getDefaultOptions().mutations.retry).toBe(false);
  });
});
