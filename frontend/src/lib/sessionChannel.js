// Tells the other tabs that the user logged out. BroadcastChannel first; a `storage` event on a key that
// holds only a timestamp where it is missing.
const CHANNEL = 'harvestx-session';
const STORAGE_KEY = 'harvestx.logout';
let sender = null;

const hasChannel = () => typeof BroadcastChannel !== 'undefined';

export function broadcastLogout() {
  try {
    if (hasChannel()) {
      sender ??= new BroadcastChannel(CHANNEL);
      sender.postMessage({ type: 'logout' });
    } else {
      localStorage.setItem(STORAGE_KEY, String(Date.now()));
    }
  } catch {
    // no channel and no storage: other tabs find out when their next request fails
  }
}

/** Calls `onLogout` when another tab logs out. Returns a function that stops listening. */
export function listenForLogout(onLogout) {
  if (hasChannel()) {
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = (event) => {
      if (event.data?.type === 'logout') onLogout();
    };
    return () => channel.close();
  }
  const onStorage = (event) => {
    if (event.key === STORAGE_KEY && event.newValue) onLogout();
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}
