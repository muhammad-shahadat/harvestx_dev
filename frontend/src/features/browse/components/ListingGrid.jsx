import { Sprout } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CardGridSkeleton } from '@/components/common/Skeletons';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import Pagination from '@/components/common/Pagination';
import ListingCard from '@/features/browse/components/ListingCard';

/** Result of a listings query as a card grid with skeletons, empty state, error state and paging. */
export default function ListingGrid({ query, emptyText }) {
  const { t } = useTranslation();
  if (query.isPending) return <CardGridSkeleton />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  const { items, pagination } = query.data;
  if (items.length === 0) {
    return <EmptyState icon={Sprout} title={emptyText ?? t('browse.empty')} description={t('browse.emptyHelp')} />;
  }
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="listing-grid">
        {items.map((listing) => (
          <ListingCard key={listing.id} listing={listing} />
        ))}
      </div>
      <Pagination pagination={pagination} />
    </div>
  );
}
