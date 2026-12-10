import { beforeEach, describe, expect, it, vi } from 'vitest';

const fakeSocket = vi.hoisted(() => ({
  connected: false,
  handlers: {},
  on: vi.fn(function (event, fn) {
    this.handlers[event] = fn;
  }),
  connect: vi.fn(),
  disconnect: vi.fn(),
}));
const ioMock = vi.hoisted(() => vi.fn(() => fakeSocket));
const refreshMock = vi.hoisted(() => vi.fn());

vi.mock('socket.io-client', () => ({ io: ioMock }));
vi.mock('@/lib/api', () => ({ refreshSession: refreshMock }));

const { connectSocket, disconnectSocket, initSocket } = await import('@/lib/socket');
const { useAuthStore } = await import('@/stores/authStore');

beforeEach(() => {
  fakeSocket.connect.mockClear();
  fakeSocket.disconnect.mockClear();
  refreshMock.mockReset();
  useAuthStore.setState({ status: 'authenticated', accessToken: 'first' });
});

describe('socket', () => {
  it('the auth callback returns the newest token each time', () => {
    connectSocket();
    const { auth } = ioMock.mock.calls[0][1];
    const cb = vi.fn();
    auth(cb);
    expect(cb).toHaveBeenLastCalledWith({ token: 'first' });
    useAuthStore.setState({ accessToken: 'second' });
    auth(cb);
    expect(cb).toHaveBeenLastCalledWith({ token: 'second' });
  });

  it('refreshes and reconnects when the server closes the socket', async () => {
    connectSocket();
    refreshMock.mockResolvedValue({});
    fakeSocket.connect.mockClear();
    fakeSocket.handlers.disconnect('io server disconnect');
    await vi.waitFor(() => expect(fakeSocket.connect).toHaveBeenCalledTimes(1));
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it('refreshes on connect_error UNAUTHENTICATED, and stays disconnected when refresh gives 401', async () => {
    connectSocket();
    refreshMock.mockRejectedValue({ status: 401 });
    fakeSocket.connect.mockClear();
    fakeSocket.handlers.connect_error({ data: { code: 'UNAUTHENTICATED' } });
    await vi.waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(fakeSocket.connect).not.toHaveBeenCalled();
  });

  it('does not refresh after a deliberate disconnect', () => {
    connectSocket();
    fakeSocket.handlers.disconnect('io client disconnect');
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it('connects on login and disconnects on logout', () => {
    useAuthStore.setState({ status: 'anonymous', accessToken: null });
    const stop = initSocket();
    fakeSocket.connect.mockClear();
    useAuthStore.setState({ status: 'authenticated', accessToken: 'tok' });
    expect(fakeSocket.connect).toHaveBeenCalled();
    useAuthStore.getState().clear();
    expect(fakeSocket.disconnect).toHaveBeenCalled();
    stop();
    disconnectSocket();
  });
});
