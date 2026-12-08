import { queryClient } from '@/lib/queryClient';
import { broadcastLogout, listenForLogout } from '@/lib/sessionChannel';
import { useAuthStore } from '@/stores/authStore';

let navigate = (to) => window.location.assign(to);

/** The router registers its navigate function here (step 3); until then a full page load is used. */
export function setNavigator(fn) {
  navigate = fn;
}

function loginUrl() {
  const { pathname, search } = window.location;
  if (pathname === '/' || pathname.startsWith('/login')) return '/login';
  return `/login?next=${encodeURIComponent(pathname + search)}`;
}

/**
 * Ends the session in this tab: clears the store and the query cache (the socket follows the store).
 * `broadcast` also logs out the other tabs. The socket disconnects because the store turns anonymous.
 */
export function endSession({ broadcast = false, redirect = true } = {}) {
  useAuthStore.getState().clear();
  queryClient.clear();
  if (broadcast) broadcastLogout();
  if (redirect) navigate(loginUrl());
}

/** Listens for a logout in another tab. Call once at app start. */
export function startSessionSync() {
  return listenForLogout(() => endSession());
}
