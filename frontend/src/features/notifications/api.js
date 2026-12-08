import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const PAGE = 20;
const LATEST = 10;

export const notificationKeys = {
  all: ['notifications'],
  list: ['notifications', 'list'],
  latest: ['notifications', 'latest'],
  unread: ['notifications', 'unread-count'],
};

/** GET /notifications (cursor list). Item: { id, type, params, entity_type, entity_id, read_at, created_at }. */
export function useNotifications() {
  return useInfiniteQuery({
    queryKey: notificationKeys.list,
    queryFn: ({ pageParam }) => api.get('/notifications', { params: { limit: PAGE, cursor: pageParam } }),
    initialPageParam: undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
}

/** The newest 10, for the bell sheet. Only loads while `enabled` (the sheet is open). */
export function useLatestNotifications(enabled) {
  return useQuery({
    queryKey: notificationKeys.latest,
    queryFn: () => api.get('/notifications', { params: { limit: LATEST } }),
    enabled,
  });
}

/** GET /notifications/unread-count -> number. */
export function useUnreadCount() {
  return useQuery({
    queryKey: notificationKeys.unread,
    queryFn: async () => (await api.get('/notifications/unread-count')).unread_count,
  });
}

/** Applies `change` to every notification in the cached lists (infinite and plain). */
function patchLists(queryClient, change) {
  queryClient.setQueryData(notificationKeys.list, (data) =>
    data && { ...data, pages: data.pages.map((page) => ({ ...page, items: page.items.map(change) })) },
  );
  queryClient.setQueryData(notificationKeys.latest, (data) => data && { ...data, items: data.items.map(change) });
}

function optimistic(queryClient, { change, countChange }) {
  return async () => {
    await queryClient.cancelQueries({ queryKey: notificationKeys.all });
    const snapshot = {
      list: queryClient.getQueryData(notificationKeys.list),
      latest: queryClient.getQueryData(notificationKeys.latest),
      unread: queryClient.getQueryData(notificationKeys.unread),
    };
    patchLists(queryClient, change);
    queryClient.setQueryData(notificationKeys.unread, countChange);
    return snapshot;
  };
}

function rollback(queryClient) {
  return (_err, _vars, snapshot) => {
    if (!snapshot) return;
    queryClient.setQueryData(notificationKeys.list, snapshot.list);
    queryClient.setQueryData(notificationKeys.latest, snapshot.latest);
    queryClient.setQueryData(notificationKeys.unread, snapshot.unread);
  };
}

/** POST /notifications/:id/read. Optimistic (one of the few allowed): the dot goes at once, rolls back on error. */
export function useMarkRead() {
  const queryClient = useQueryClient();
  const now = () => new Date().toISOString();
  return useMutation({
    mutationFn: (id) => api.post(`/notifications/${id}/read`),
    onMutate: (id) =>
      optimistic(queryClient, {
        change: (n) => (n.id === id && !n.read_at ? { ...n, read_at: now() } : n),
        countChange: (count) => (typeof count === 'number' ? Math.max(0, count - 1) : count),
      })(),
    onError: rollback(queryClient),
    onSettled: () => queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  });
}

/** POST /notifications/read-all. Optimistic. */
export function useMarkAllRead() {
  const queryClient = useQueryClient();
  const now = () => new Date().toISOString();
  return useMutation({
    mutationFn: () => api.post('/notifications/read-all'),
    onMutate: () =>
      optimistic(queryClient, {
        change: (n) => (n.read_at ? n : { ...n, read_at: now() }),
        countChange: () => 0,
      })(),
    onError: rollback(queryClient),
    onSettled: () => queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  });
}
