import { create } from 'zustand';

/**
 * status: 'loading' (app start), 'authenticated', 'anonymous', 'unreachable' (server not reachable at start).
 * The access token lives here, in memory only. Server data (the /users/me profile) lives in React Query.
 */
export const useAuthStore = create((set) => ({
  status: 'loading',
  accessToken: null,
  user: null, // { id, email, full_name, role, account_status, preferred_language } from login or refresh
  error: null, // why the start failed, when status is 'unreachable'
  setStatus: (status) => set({ status, error: null }),
  setSession: ({ accessToken, user }) => set({ accessToken, user }),
  setUnreachable: (error) => set({ status: 'unreachable', error }),
  clear: () => set({ status: 'anonymous', accessToken: null, user: null, error: null }),
}));
