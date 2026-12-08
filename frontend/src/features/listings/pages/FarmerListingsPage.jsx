import { Link, useSearchParams } from 'react-router';
import { Plus, Sprout } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { CardGridSkeleton } from '@/components/common/Skeletons';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useFarmerDashboard } from '@/features/dashboards/api';
import { useMyListings } from '@/features/listings/api';
import FarmerListingCard from '@/features/listings/components/FarmerListingCard';
import { LISTING_TABS, tabCount, tabMatches } from '@/features/listings/listingTabs';
import { useUnitFor } from '@/features/listings/unitLookup';
import { toLocaleDigits } from '@/lib/format';
import { useLang } from '@/hooks/useLang';

/**
 * /farmer/listings. The server pages the list and filters nothing, so the status tabs filter the cards of the
 * current page; each tab's number is the farmer's total for that status, from the dashboard.
 */
export default function FarmerListingsPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const tab = LISTING_TABS.some((x) => x.key === params.get('status')) ? params.get('status') : 'all';
  const listings = useMyListings(page);
  const dashboard = useFarmerDashboard();
  const unitFor = useUnitFor();

  function changeTab(next) {
    const copy = new URLSearchParams(params);
    if (next === 'all') copy.delete('status');
    else copy.set('status', next);
    setParams(copy);
  }

  const newListing = (
    <Button asChild className="h-11">
      <Link to="/farmer/listings/new">
        <Plus className="size-5" aria-hidden="true" />
        {t('farmerListings.new')}
      </Link>
    </Button>
  );

  let body;
  if (listings.isPending) {
    body = <CardGridSkeleton />;
  } else if (listings.isError) {
    body = <ErrorState error={listings.error} onRetry={listings.refetch} />;
  } else {
    const { items, pagination } = listings.data;
    const shown = items.filter((item) => tabMatches(tab, item.status));
    if (pagination.total === 0) {
      body = <EmptyState icon={Sprout} title={t('farmerListings.empty')} description={t('farmerListings.emptyHelp')} />;
    } else if (shown.length === 0) {
      body = (
        <EmptyState
          title={t('farmerListings.noneOnPage')}
          description={pagination.total_pages > 1 ? t('farmerListings.noneOnPageHelp') : undefined}
        />
      );
    } else {
      body = (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((item) => (
            <li key={item.id}>
              <FarmerListingCard listing={item} unit={unitFor(item)} />
            </li>
          ))}
        </ul>
      );
    }
  }

  const counts = dashboard.data?.listings?.counts;
  return (
    <div className="space-y-6">
      <PageHeader title={t('farmerListings.title')} subtitle={t('farmerListings.subtitle')} actions={newListing} />
      <Tabs value={tab} onValueChange={changeTab}>
        <div className="overflow-x-auto pb-1">
          <TabsList className="h-auto w-max">
            {LISTING_TABS.map((x) => {
              const count = tabCount(x.key, counts);
              return (
                <TabsTrigger key={x.key} value={x.key} className="min-h-11 px-3">
                  {t(`farmerListings.tabs.${x.key}`)}
                  {count !== null && (
                    <span className="ms-1.5 tabular-nums text-muted-foreground">({toLocaleDigits(count, lang)})</span>
                  )}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </div>
      </Tabs>
      {body}
      {listings.data && <Pagination pagination={listings.data.pagination} />}
    </div>
  );
}
