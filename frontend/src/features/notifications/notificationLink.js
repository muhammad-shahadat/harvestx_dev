import { ROLES } from '@/lib/constants';

/**
 * Where a notification leads, by `entity_type`. One row per type.
 * `built` is false until the step that makes the route exists; until then the link goes to /notifications.
 * Later steps flip the flag (FE-Step 13 orders, 11 chats, 19 complaints, 20 payouts, 21 demand, 22 support...).
 * `path(n, role)` returns the route.
 */
const LINKS = {
  order: { built: false, path: (n) => `/orders/${n.entity_id}` },
  complaint: { built: false, path: (n) => `/complaints/${n.entity_id}` },
  conversation: { built: false, path: (n) => `/chats/${n.entity_id}` },
  role_application: { built: true, path: () => '/applications' },
  support_request: { built: false, path: (n) => `/support/${n.entity_id}` },
  listing: { built: false, path: (n) => `/farmer/listings/${n.entity_id}` },
  demand_request: {
    built: false,
    path: (n, role) =>
      role === ROLES.FARMER ? `/farmer/demand-board/${n.entity_id}` : `/buyer/demand-requests/${n.entity_id}`,
  },
  demand_offer: {
    built: false,
    // The buyer reads offers on the request; the farmer finds them in "my offers".
    path: (n, role) =>
      role === ROLES.FARMER
        ? '/farmer/offers'
        : n.params?.demand_id
          ? `/buyer/demand-requests/${n.params.demand_id}`
          : '/buyer/demand-requests',
  },
  payout: { built: false, path: () => '/farmer/payouts' },
  report: { built: false, path: () => '/account/reports' },
  // Suspension, ban, reinstatement and withdrawn verification are about the user's own account.
  user: { built: true, path: () => '/account' },
};

export const NOTIFICATIONS_PATH = '/notifications';

/** Route for a notification. Unknown or not yet built entity: the notifications page. */
export function notificationLink(notification, role) {
  const link = LINKS[notification?.entity_type];
  if (!link || !link.built || !notification.entity_id) return NOTIFICATIONS_PATH;
  return link.path(notification, role);
}
