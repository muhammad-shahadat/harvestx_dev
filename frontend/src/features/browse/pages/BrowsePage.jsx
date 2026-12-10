import { Link, useSearchParams } from 'react-router';
import { TrendingUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import PageHeader from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import BrowseFilters from '@/features/browse/components/BrowseFilters';
import { readBrowseParams } from '@/features/browse/browseParams';
import ListingGrid from '@/features/browse/components/ListingGrid';
import { useListings } from '@/features/browse/api';

/** /browse: search and filters in the URL, card grid below. */
export default function BrowsePage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const listings = useListings(readBrowseParams(params));
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('browse.title')}
        subtitle={t('browse.subtitle')}
        actions={
          <Button asChild variant="outline" className="h-11 gap-2">
            <Link to="/prices">
              <TrendingUp className="size-5" aria-hidden="true" />
              {t('nav.prices')}
            </Link>
          </Button>
        }
      />
      <BrowseFilters />
      <ListingGrid query={listings} />
    </div>
  );
}
