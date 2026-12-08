import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { TooltipProvider } from '@/components/ui/tooltip';
import i18n from '@/i18n';
import bn from '@/i18n/bn.json';
import en from '@/i18n/en.json';
import { server } from '@/test/setup';
import { queryClient } from '@/lib/queryClient';
import { useAuthStore } from '@/stores/authStore';
import { ROLES } from '@/lib/constants';
import NotificationItem from '@/features/notifications/NotificationItem';
import { notificationKeys } from '@/features/notifications/api';
import { notificationLink } from '@/features/notifications/notificationLink';
import { NOTIFICATION_TYPES, notificationText } from '@/features/notifications/notificationText';
import { useOpenNotification } from '@/features/notifications/useOpenNotification';

const dig = (obj, path) => path.split('.').reduce((node, key) => node?.[key], obj);

describe('notification texts', () => {
  it.each(NOTIFICATION_TYPES)('%s has a Bengali and an English text', (type) => {
    for (const resource of [bn, en]) {
      const text = dig(resource.notifications, type);
      expect(typeof text, `notifications.${type}`).toBe('string');
      expect(text.trim().length).toBeGreaterThan(0);
    }
  });

  it('fills in the number, the money and the date, and adds the reason', async () => {
    await i18n.changeLanguage('en');
    const text = notificationText(
      {
        type: 'order.paid',
        params: { order_number: 'HX-1001', amount: '1250.50', reason: 'checked by staff' },
      },
      i18n.t,
      'en',
    );
    expect(text).toContain('HX-1001');
    expect(text).toContain('৳1,250.50');
    expect(text).toMatch(/Reason: checked by staff$/);
  });

  it('shows the fallback for an unknown type, never the raw code', async () => {
    await i18n.changeLanguage('en');
    const text = notificationText({ type: 'brand_new.thing', params: {} }, i18n.t, 'en');
    expect(text).toBe('You have a new update.');
    expect(text).not.toContain('brand_new');
    await i18n.changeLanguage('bn');
    expect(notificationText({ type: 'brand_new.thing' }, i18n.t, 'bn')).toBe(
      bn.notifications.fallback,
    );
  });
});

describe('notificationLink', () => {
  it('opens the order page for an order notification', () => {
    expect(notificationLink({ entity_type: 'order', entity_id: 'o1' }, ROLES.FARMER)).toBe('/orders/o1');
  });

  it('opens /applications for an application notification', () => {
    expect(
      notificationLink({ entity_type: 'role_application', entity_id: 'a1' }, ROLES.GENERAL_USER),
    ).toBe('/applications');
  });

  it('goes to /notifications for an unknown entity type or a page that is not built yet', () => {
    expect(notificationLink({ entity_type: 'moon_base', entity_id: '1' }, ROLES.BUYER)).toBe(
      '/notifications',
    );
    expect(notificationLink({ entity_type: 'support_request', entity_id: '1' }, ROLES.BUYER)).toBe(
      '/notifications',
    );
    expect(notificationLink({ entity_type: null, entity_id: null }, ROLES.BUYER)).toBe(
      '/notifications',
    );
  });
});

function Where() {
  const { pathname } = useLocation();
  return <p data-testid="where">{pathname}</p>;
}

function Row({ notification }) {
  const open = useOpenNotification();
  return (
    <ul>
      <NotificationItem notification={notification} onOpen={open} />
    </ul>
  );
}

const unreadNotification = {
  id: '77',
  type: 'application.approved',
  params: { kind: 'farmer' },
  entity_type: 'role_application',
  entity_id: 'app-1',
  read_at: null,
  created_at: new Date().toISOString(),
};

beforeEach(async () => {
  await i18n.changeLanguage('en');
  queryClient.clear();
  useAuthStore.setState({
    status: 'authenticated',
    accessToken: 't',
    user: { id: '1', role: ROLES.GENERAL_USER },
  });
});

describe('clicking a notification', () => {
  it('marks it read at once, calls the server, and goes to the linked page', async () => {
    let called = false;
    server.use(
      http.post('*/api/v1/notifications/77/read', () => {
        called = true;
        return HttpResponse.json({
          success: true,
          message: 'ok',
          payload: { ...unreadNotification, read_at: 'now' },
        });
      }),
    );
    queryClient.setQueryData(notificationKeys.latest, {
      items: [unreadNotification],
      next_cursor: null,
    });
    queryClient.setQueryData(notificationKeys.unread, 3);

    render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <MemoryRouter initialEntries={['/notifications']}>
            <Routes>
              <Route path="/notifications" element={<Row notification={unreadNotification} />} />
              <Route path="*" element={<Where />} />
            </Routes>
          </MemoryRouter>
        </TooltipProvider>
      </QueryClientProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: /Your application was approved/ }));

    expect(await screen.findByTestId('where')).toHaveTextContent('/applications');
    await waitFor(() => expect(called).toBe(true));
    // The optimistic update ran before the answer came.
    expect(queryClient.getQueryData(notificationKeys.latest).items[0].read_at).toBeTruthy();
    expect(queryClient.getQueryData(notificationKeys.unread)).toBe(2);
  });
});
