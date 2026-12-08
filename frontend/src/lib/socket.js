import { io } from 'socket.io-client';
import { refreshSession } from '@/lib/api';
import { useAuthStore } from '@/stores/authStore';

const RETRY_MS = 5000;
let socket = null;
let recovering = false;
let retryTimer = null;

const isAuthenticated = () => useAuthStore.getState().status === 'authenticated';

/** The socket, or null before the first connect. Later steps add their listeners with `getSocket()?.on(...)`. */
export const getSocket = () => socket;

async function recover() {
  if (recovering || !socket) return;
  recovering = true;
  try {
    await refreshSession();
    if (isAuthenticated()) socket?.connect();
  } catch (err) {
    // 401: the session is over, stay disconnected. Network or 5xx: try again later.
    if (err?.status !== 401 && isAuthenticated()) {
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => {
        if (socket && !socket.connected && isAuthenticated()) recover();
      }, RETRY_MS);
    }
  } finally {
    recovering = false;
  }
}

export function connectSocket() {
  if (!socket) {
    socket = io(import.meta.env.VITE_SOCKET_URL || undefined, {
      // A callback, so every (re)connect sends the newest token.
      auth: (cb) => cb({ token: useAuthStore.getState().accessToken }),
      withCredentials: true,
      autoConnect: false,
    });
    socket.on('disconnect', (reason) => {
      if (reason !== 'io client disconnect' && isAuthenticated()) recover();
    });
    socket.on('connect_error', (err) => {
      if (err?.data?.code === 'UNAUTHENTICATED' && isAuthenticated()) recover();
    });
  }
  if (!socket.connected) socket.connect();
  return socket;
}

export function disconnectSocket() {
  clearTimeout(retryTimer);
  socket?.disconnect();
}

/** Connects when the user is authenticated and disconnects when not. Call once at app start. */
export function initSocket() {
  const sync = (status) => (status === 'authenticated' ? connectSocket() : disconnectSocket());
  sync(useAuthStore.getState().status);
  return useAuthStore.subscribe((state, prev) => {
    if (state.status !== prev.status) sync(state.status);
  });
}
