import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import ErrorState from '@/components/common/ErrorState';
import LoadingButton from '@/components/common/LoadingButton';
import Timeline from '@/components/common/Timeline';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useOrderHistory } from '@/features/orders/api';
import { historyActor, historyTitle } from '@/features/orders/orderHistory';

/**
 * The order's status history. The server sends it oldest first as a cursor list; the page shows newest first, and
 * "Load more" brings the later entries.
 */
export default function OrderHistoryCard({ orderId }) {
  const { t } = useTranslation();
  const history = useOrderHistory(orderId);

  const items = useMemo(() => {
    const all = (history.data?.pages ?? []).flatMap((page) => page.items);
    return all
      .map((item) => {
        const actor = historyActor(item, t);
        return {
          id: item.id,
          title: historyTitle(item, t),
          description: [actor && t('orders.history.by', { who: actor }), item.reason]
            .filter(Boolean)
            .join(' · '),
          at: item.created_at,
        };
      })
      .reverse();
  }, [history.data, t]);

  let body;
  if (history.isPending) {
    body = <Skeleton className="h-24 w-full" />;
  } else if (history.isError) {
    body = <ErrorState error={history.error} onRetry={history.refetch} />;
  } else {
    body = (
      <>
        <Timeline
          items={items}
          empty={<p className="text-sm text-muted-foreground">{t('orders.history.empty')}</p>}
        />
        {history.hasNextPage && (
          <LoadingButton
            variant="outline"
            className="h-11"
            pending={history.isFetchingNextPage}
            onClick={() => history.fetchNextPage()}
          >
            {t('common.loadMore')}
          </LoadingButton>
        )}
      </>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('orders.history.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">{body}</CardContent>
    </Card>
  );
}
