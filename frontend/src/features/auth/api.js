import { useQuery } from '@tanstack/react-query';
import { api, refreshSession } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';
import { endSession } from '@/lib/session';
import { useAuthStore } from '@/stores/authStore';

export const ME_KEY = ['auth', 'me'];

const fetchMe = () => api.get('/users/me');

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
