import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '@/lib/queryClient';
import { broadcastLogout } from '@/lib/sessionChannel';
import { setNavigator, startSessionSync } from '@/lib/session';
import { useAuthStore } from '@/stores/authStore';

// A minimal BroadcastChannel: a message reaches every other instance with the same name.
class FakeChannel {
  static all = [];
  constructor(name) {
    this.name = name;
    this.onmessage = null;
    FakeChannel.all.push(this);
  }
  postMessage(data) {
    FakeChannel.all
      .filter((c) => c !== this && c.name === this.name)
      .forEach((c) => c.onmessage?.({ data }));
  }
  close() {
    FakeChannel.all = FakeChannel.all.filter((c) => c !== this);
  }
}

let navigate;
beforeEach(() => {
  navigate = vi.fn();
  setNavigator(navigate);
  useAuthStore.setState({ status: 'authenticated', accessToken: 'tok', user: { id: '1' } });
  queryClient.setQueryData(['x'], 1);
});
afterEach(() => vi.unstubAllGlobals());

describe('multi-tab logout', () => {
  it('a logout in another tab clears the store and the query cache and goes to /login', () => {
    FakeChannel.all = [];
    vi.stubGlobal('BroadcastChannel', FakeChannel);
    const stop = startSessionSync();
    new FakeChannel('harvestx-session').postMessage({ type: 'logout' }); // the other tab
    expect(useAuthStore.getState()).toMatchObject({ status: 'anonymous', accessToken: null });
    expect(queryClient.getQueryData(['x'])).toBeUndefined();
    expect(navigate).toHaveBeenCalledWith('/login');
    stop();
  });

  it('broadcastLogout reaches a listening tab', () => {
    FakeChannel.all = [];
    vi.stubGlobal('BroadcastChannel', FakeChannel);
    const stop = startSessionSync();
    broadcastLogout();
    expect(useAuthStore.getState().status).toBe('anonymous');
    stop();
  });

  it('falls back to a storage event where BroadcastChannel is missing', () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    const stop = startSessionSync();
    window.dispatchEvent(new StorageEvent('storage', { key: 'harvestx.logout', newValue: '123' }));
    expect(useAuthStore.getState().status).toBe('anonymous');
    stop();
  });
});
