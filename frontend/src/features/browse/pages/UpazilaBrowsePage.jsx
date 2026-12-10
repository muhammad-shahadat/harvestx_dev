import { useParams, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import ListingGrid from '@/features/browse/components/ListingGrid';
import MarketPrices from '@/features/browse/components/MarketPrices';
import { useUpazilaListings } from '@/features/browse/api';
import { placeOf } from '@/features/browse/listingFields';
import { useLang } from '@/hooks/useLang';
import { isApiError } from '@/lib/errors';
import { pickName } from '@/lib/format';

/** /browse/upazila/:id: the upazila's listings and a "Market prices" panel (below the grid on mobile). */
export default function UpazilaBrowsePage() {
  const { t } = useTranslation();
  const lang = useLang();
  const { id } = useParams();
  const [params] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const listings = useUpazilaListings(id, page);

  if (listings.isError && isApiError(listings.error) && listings.error.status === 404) return <NotFoundState />;
  // The endpoint returns no upazila record; the name comes from the first listing.
  const first = listings.data?.items?.[0];
  const upazilaName = first ? pickName(placeOf(first, 'upazila'), lang) : '';
  return (
    <div className="space-y-6">
      <PageHeader title={upazilaName ? t('browse.upazilaNamed', { name: upazilaName }) : t('browse.upazilaTitle')} backTo="/browse" />
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <ListingGrid query={listings} />
        <aside aria-label={t('browse.marketPrices')} className="lg:sticky lg:top-4 lg:self-start">
          <MarketPrices upazilaId={id} />
        </aside>
      </div>
    </div>
  );
}
