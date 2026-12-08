import { useMutation, useQuery } from '@tanstack/react-query';
import { api, refreshSession } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';
import { endSession } from '@/lib/session';
import { useAuthStore } from '@/stores/authStore';

export const ME_KEY = ['auth', 'me'];

/**
 * GET /users/me. The signed-in user in the store (from login or refresh) is updated from it, so a role that changed
 * (an approved application) or a suspension shows at once, not at the next refresh.
 */
const fetchMe = async () => {
  const me = await api.get('/users/me');
  const fresh = Object.fromEntries(
    ['role', 'account_status', 'full_name', 'preferred_language'].filter((key) => me[key] !== undefined).map((key) => [key, me[key]]),
  );
  useAuthStore.setState((state) => (state.user ? { user: { ...state.user, ...fresh } } : state));
  return me;
};

/** The signed-in user's full record: permissions, farmer_profile, buyer_profile, latest_application. */
export function useMe() {
  const status = useAuthStore((s) => s.status);
  return useQuery({ queryKey: ME_KEY, queryFn: fetchMe, enabled: status === 'authenticated' });
}

/** POST /auth/logout, then ends the session here and in the other tabs, even if the call fails. */
export async function logout() {
  try {
    await api.post('/auth/logout');
  } catch {
    // The local session ends anyway; the cookie expires on its own.
  }
  endSession({ broadcast: true });
}

let inflight = null;

/**
 * App start: refresh, then GET /users/me.
 * 401 -> anonymous. Network error or 5xx -> 'unreachable', and a stored session is left alone.
 * The Retry button runs it again.
 */
export function bootstrapSession() {
  inflight ??= run().finally(() => {
    inflight = null;
  });
  return inflight;
}

async function run() {
  useAuthStore.getState().setStatus('loading');
  try {
    await refreshSession();
    await queryClient.fetchQuery({ queryKey: ME_KEY, queryFn: fetchMe, staleTime: 0, retry: false });
    useAuthStore.getState().setStatus('authenticated');
  } catch (err) {
    if (err?.status === 401) useAuthStore.getState().clear();
    else useAuthStore.getState().setUnreachable(err);
  }
}

/**
 * Finishes a login: keeps the session in the store, then reads GET /users/me
 * (permissions and profiles are not in the login payload). If that read fails the session is dropped.
 */
async function completeLogin(payload) {
  const store = useAuthStore.getState();
  store.setSession({ accessToken: payload.access_token, user: payload.user });
  try {
    await queryClient.fetchQuery({ queryKey: ME_KEY, queryFn: fetchMe, staleTime: 0, retry: false });
  } catch (err) {
    useAuthStore.getState().clear();
    throw err;
  }
  useAuthStore.getState().setStatus('authenticated');
  return payload.user;
}

/** POST /auth/login. Resolves with the user once /users/me has loaded. */
export function useLogin() {
  return useMutation({
    mutationFn: async (values) => completeLogin(await api.post('/auth/login', values)),
  });
}

/** POST /auth/google with the Google ID token. */
export function useGoogleLogin() {
  return useMutation({
    mutationFn: async ({ idToken, language }) =>
      completeLogin(await api.post('/auth/google', { id_token: idToken, preferred_language: language })),
  });
}

/** POST /auth/register. The answer is the same for an existing email. */
export function useRegister() {
  return useMutation({ mutationFn: (values) => api.post('/auth/register', values) });
}

/** POST /auth/verify-email */
export function useVerifyEmail() {
  return useMutation({ mutationFn: (token) => api.post('/auth/verify-email', { token }) });
}

/** POST /auth/verify-email/resend */
export function useResendVerification() {
  return useMutation({ mutationFn: (email) => api.post('/auth/verify-email/resend', { email }) });
}

/** POST /auth/forgot-password */
export function useForgotPassword() {
  return useMutation({ mutationFn: (email) => api.post('/auth/forgot-password', { email }) });
}

/** POST /auth/reset-password. The server ends every session of the user. */
export function useResetPassword() {
  return useMutation({ mutationFn: ({ token, password }) => api.post('/auth/reset-password', { token, password }) });
}
