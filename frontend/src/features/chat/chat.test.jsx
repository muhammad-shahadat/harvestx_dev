import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { TooltipProvider } from '@/components/ui/tooltip';
import i18n from '@/i18n';
import bn from '@/i18n/bn.json';
import en from '@/i18n/en.json';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import { ROLES } from '@/lib/constants';
import { useAuthStore } from '@/stores/authStore';
import { chatKeys } from '@/features/chat/api';
import { flattenMessages, insertMessage } from '@/features/chat/messages';
import ChatPage from '@/features/chat/pages/ChatPage';
import { useChatSocket } from '@/features/chat/useChatSocket';

// A socket we can push events into.
const fakeSocket = vi.hoisted(() => {
  const handlers = {};
  return {
    handlers,
    on: (event, fn) => {
      (handlers[event] ??= new Set()).add(fn);
    },
    off: (event, fn) => handlers[event]?.delete(fn),
    emit: (event, payload) => handlers[event]?.forEach((fn) => fn(payload)),
  };
});
vi.mock('@/lib/socket', () => ({ getSocket: () => fakeSocket }));

const ok = (payload, status = 200) => HttpResponse.json({ success: true, message: 'ok', payload }, { status });
const fail = (status, code, message) => HttpResponse.json({ success: false, code, message, errors: [] }, { status });

const msg = (id, sender, body, extra = {}) => ({
  id,
  conversation_id: 'c1',
  sender_id: sender,
  body,
  was_masked: false,
  created_at: '2026-12-08T05:00:00.000Z',
  ...extra,
});

const conversation = (extra = {}) => ({
  id: 'c1',
  listing_id: 'l1',
  offer_id: null,
  my_role: 'farmer',
  crop_id: 1,
  crop_name_bn: 'আলু',
  crop_name_en: 'Potato',
  counterpart: { id: '2', full_name: 'Rahim Buyer', role: 'buyer', is_verified_farmer: false, business_name: null },
  listing: { id: 'l1', status: 'live', is_live: true },
  offer: null,
  unread_count: 0,
  blocked_by_me: false,
  can_send: true,
  ...extra,
});

function Harness() {
  useChatSocket();
  return <ChatPage />;
}

function renderThread() {
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <MemoryRouter initialEntries={['/chats/c1']}>
          <Routes>
            <Route path="/chats/:id" element={<Harness />} />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

function useBackend({ messages = () => ({ items: [], next_cursor: null }), detail = conversation() } = {}) {
  server.use(
    http.get('*/api/v1/conversations/c1', () => ok(detail)),
    http.get('*/api/v1/conversations/c1/messages', ({ request }) =>
      ok(messages(new URL(request.url).searchParams.get('cursor'))),
    ),
    http.post('*/api/v1/conversations/c1/read', () => ok({ id: 'c1' })),
    http.get('*/api/v1/units', () => ok({ items: [], pagination: {} })),
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  for (const set of Object.values(fakeSocket.handlers)) set.clear();
  useAuthStore.setState({ status: 'authenticated', accessToken: 't', user: { id: '1', role: ROLES.FARMER } });
});

describe('message helpers', () => {
  it('joins cursor pages oldest first, each message once', () => {
    // Pages arrive newest first; page 2 holds the older messages. "9" and "10" show that ids compare as numbers.
    const data = {
      pages: [
        { items: [msg('30', '2', 'third'), msg('10', '1', 'second')], next_cursor: '10' },
        { items: [msg('9', '2', 'first'), msg('10', '1', 'second')], next_cursor: null },
      ],
    };
    expect(flattenMessages(data).map((m) => m.body)).toEqual(['first', 'second', 'third']);
  });

  it('inserting a message twice keeps one copy, and a missing cache stays missing', () => {
    const data = { pages: [{ items: [msg('10', '1', 'old')], next_cursor: null }] };
    const once = insertMessage(data, msg('11', '2', 'new'));
    const twice = insertMessage(once, msg('11', '2', 'new'));
    expect(twice.pages[0].items.map((m) => m.id)).toEqual(['11', '10']);
    expect(insertMessage(undefined, msg('11', '2', 'new'))).toBeUndefined();
  });
});

describe('thread', () => {
  it('shows the newest message at the bottom and loads older ones above it by cursor', async () => {
    let cursors = [];
    useBackend({
      messages: (cursor) => {
        cursors.push(cursor);
        return cursor
          ? { items: [msg('9', '2', 'oldest')], next_cursor: null }
          : { items: [msg('11', '2', 'newest'), msg('10', '1', 'middle')], next_cursor: '10' };
      },
    });
    renderThread();
    await screen.findByText('newest');
    await userEvent.click(screen.getByRole('button', { name: 'Load older messages' }));
    await screen.findByText('oldest');
    const bodies = within(screen.getByRole('list', { name: 'Messages' }))
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(bodies[0]).toContain('oldest');
    expect(bodies[1]).toContain('middle');
    expect(bodies[2]).toContain('newest');
    expect(cursors).toEqual([null, '10']);
    expect(screen.queryByRole('button', { name: 'Load older messages' })).toBeNull();
  });

  it('adds a socket message once, even when the refetch returns it too', async () => {
    let served = [msg('10', '2', 'hello')];
    useBackend({ messages: () => ({ items: served, next_cursor: null }) });
    renderThread();
    await screen.findByText('hello');

    const pushed = msg('11', '2', 'from the socket');
    act(() => fakeSocket.emit('message.created', pushed));
    expect(await screen.findByText('from the socket')).toBeInTheDocument();

    // The server now lists it as well; the refetch must not make a second row.
    served = [pushed, ...served];
    await act(() => queryClient.invalidateQueries({ queryKey: chatKeys.messages('c1') }));
    await waitFor(() => expect(screen.getAllByText('from the socket')).toHaveLength(1));
    expect(screen.getAllByText('hello')).toHaveLength(1);

    // And the same event twice still gives one row.
    act(() => fakeSocket.emit('message.created', pushed));
    expect(screen.getAllByText('from the socket')).toHaveLength(1);
  });

  it('marks the thread read when it opens and again when the other side writes', async () => {
    let reads = 0;
    useBackend({ messages: () => ({ items: [msg('10', '2', 'hello')], next_cursor: null }) });
    server.use(
      http.post('*/api/v1/conversations/c1/read', () => {
        reads += 1;
        return ok({ id: 'c1' });
      }),
    );
    renderThread();
    await screen.findByText('hello');
    await waitFor(() => expect(reads).toBe(1));
    act(() => fakeSocket.emit('message.created', msg('11', '2', 'again')));
    await waitFor(() => expect(reads).toBe(2));
    // My own message does not need a read.
    act(() => fakeSocket.emit('message.created', msg('12', '1', 'my own')));
    await screen.findByText('my own');
    expect(reads).toBe(2);
  });

  it('shows the hidden-contact notice under a masked message only', async () => {
    useBackend({
      messages: () => ({
        items: [msg('11', '1', 'call me at ***', { was_masked: true }), msg('10', '2', 'plain')],
        next_cursor: null,
      }),
    });
    renderThread();
    await screen.findByText('call me at ***');
    expect(screen.getAllByText('Contact details were hidden. Keep contact inside HarvestX.')).toHaveLength(1);
  });

  it('shows the server answer when the other user has blocked the sender (CHAT_BLOCKED)', async () => {
    useBackend();
    server.use(
      http.post('*/api/v1/conversations/c1/messages', () => fail(403, 'CHAT_BLOCKED', 'You cannot message this user')),
    );
    renderThread();
    await userEvent.type(await screen.findByLabelText('Write a message'), 'hello there');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('You cannot message this user.');
    expect(screen.getByText('hello there')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send again' })).toBeInTheDocument();
  });

  it('shows a sent message as pending and then once from the server', async () => {
    useBackend();
    let release;
    server.use(
      http.post('*/api/v1/conversations/c1/messages', async () => {
        await new Promise((resolve) => {
          release = resolve;
        });
        return ok(msg('20', '1', 'on my way'), 201);
      }),
    );
    renderThread();
    await userEvent.type(await screen.findByLabelText('Write a message'), 'on my way{Enter}');
    expect(await screen.findByText('Sending…')).toBeInTheDocument();
    release();
    await waitFor(() => expect(screen.queryByText('Sending…')).toBeNull());
    expect(screen.getAllByText('on my way')).toHaveLength(1);
  });

  it('replaces the composer with an unblock prompt after I blocked the user', async () => {
    useBackend({ detail: conversation({ blocked_by_me: true, can_send: false }) });
    renderThread();
    expect(await screen.findByText(/You blocked Rahim Buyer/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Write a message')).toBeNull();
    expect(screen.getByRole('button', { name: 'Unblock' })).toBeInTheDocument();
  });

  it('lets a buyer make an order from the thread when the draft is ready', async () => {
    useAuthStore.setState({ user: { id: '2', role: ROLES.BUYER } });
    useBackend({ detail: conversation({ my_role: 'buyer' }) });
    server.use(http.get('*/api/v1/conversations/c1/order-draft', () => ok({ conversation_id: 'c1' })));
    renderThread();
    const link = await screen.findByRole('link', { name: 'Make an order' });
    expect(link).toHaveAttribute('href', '/orders/new?conversation=c1');
  });

  it('disables "Make an order" and says why when the offer has no listing yet', async () => {
    useAuthStore.setState({ user: { id: '2', role: ROLES.BUYER } });
    useBackend({ detail: conversation({ my_role: 'buyer' }) });
    server.use(
      http.get('*/api/v1/conversations/c1/order-draft', () =>
        fail(409, 'OFFER_LISTING_REQUIRED', 'The farmer has not linked a listing'),
      ),
    );
    renderThread();
    expect(await screen.findByText(/after the farmer links a listing/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Make an order' })).toBeDisabled();
  });
});

describe('texts', () => {
  const dig = (obj, path) => path.split('.').reduce((node, key) => node?.[key], obj);
  it.each(['errors.CHAT_BLOCKED', 'chat.masked', 'chat.makeOrder', 'blocks.emptyTitle', 'reports.emptyTitle', 'status.report.open'])(
    '%s is in Bengali and English',
    (key) => {
      expect(dig(bn, key)).toBeTruthy();
      expect(dig(en, key)).toBeTruthy();
    },
  );
});
