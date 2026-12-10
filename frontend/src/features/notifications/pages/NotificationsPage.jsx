import { Bell } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import LoadingButton from '@/components/common/LoadingButton';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import { Card } from '@/components/ui/card';
import NotificationItem from '@/features/notifications/NotificationItem';
import { useMarkAllRead, useNotifications } from '@/features/notifications/api';
import { useOpenNotification } from '@/features/notifications/useOpenNotification';

/** /notifications: cursor list with "Load more". */
export default function NotificationsPage() {
  const { t } = useTranslation();
  const query = useNotifications();
  const markAll = useMarkAllRead();
  const open = useOpenNotification();
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const hasUnread = items.some((n) => !n.read_at);

  if (query.isPending) return <PageSkeleton />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title={t('nav.notifications')}
        actions={
          <LoadingButton
            variant="outline"
            className="h-11"
            pending={markAll.isPending}
            disabled={!hasUnread}
            onClick={() => markAll.mutate()}
          >
            {t('notifications.markAllRead')}
          </LoadingButton>
        }
      />
      {items.length === 0 ? (
        <EmptyState icon={Bell} title={t('notifications.emptyTitle')} description={t('notifications.emptyText')} />
      ) : (
        <Card className="p-2">
          <ul className="space-y-1">
            {items.map((n) => (
              <NotificationItem key={n.id} notification={n} onOpen={open} />
            ))}
          </ul>
        </Card>
      )}
      {query.hasNextPage && (
        <div className="flex justify-center">
          <LoadingButton
            variant="outline"
            className="h-11"
            pending={query.isFetchingNextPage}
            onClick={() => query.fetchNextPage()}
          >
            {t('common.loadMore')}
          </LoadingButton>
        </div>
      )}
    </div>
  );
}
