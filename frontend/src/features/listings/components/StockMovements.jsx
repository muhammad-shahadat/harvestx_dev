import { useTranslation } from 'react-i18next';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import DateTime from '@/components/common/DateTime';
import LoadingButton from '@/components/common/LoadingButton';
import Quantity from '@/components/common/Quantity';
import { Skeleton } from '@/components/ui/skeleton';
import { useStockMovements } from '@/features/listings/api';
import { cn } from '@/lib/utils';

/** Stock history, newest first, loaded 20 at a time. `delta` is signed text ("-5", "12.5"); it is shown as it comes. */
export default function StockMovements({ listingId, unit }) {
  const { t } = useTranslation();
  const movements = useStockMovements(listingId);

  if (movements.isPending) return <Skeleton className="h-24 w-full" />;
  if (movements.isError) return <ErrorState error={movements.error} onRetry={movements.refetch} />;
  const items = movements.data.pages.flatMap((p) => p.items);
  if (items.length === 0) return <EmptyState title={t('farmerListings.noMovements')} className="py-6" />;

  return (
    <div className="space-y-3">
      <ul className="divide-y">
        {items.map((m) => {
          const negative = m.delta.startsWith('-');
          return (
            <li key={m.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-medium">{t(`farmerListings.movementReason.${m.reason}`, { defaultValue: m.reason })}</p>
                <p className="text-sm text-muted-foreground">
                  <DateTime value={m.created_at} />
                </p>
              </div>
              <span className={cn('font-semibold', negative && 'text-destructive-text')}>
                <Quantity value={negative ? m.delta : `+${m.delta}`} unit={unit} />
              </span>
            </li>
          );
        })}
      </ul>
      {movements.hasNextPage && (
        <LoadingButton
          variant="outline"
          className="h-11 w-full"
          pending={movements.isFetchingNextPage}
          onClick={() => movements.fetchNextPage()}
        >
          {t('common.loadMore')}
        </LoadingButton>
      )}
    </div>
  );
}
