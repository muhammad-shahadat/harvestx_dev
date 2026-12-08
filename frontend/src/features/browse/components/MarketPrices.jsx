import { useTranslation } from 'react-i18next';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import RetailPrice from '@/components/common/RetailPrice';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { placeOf, unitOf } from '@/features/browse/listingFields';
import { useRetailPrices } from '@/features/browse/api';
import { useLang } from '@/hooks/useLang';
import { pickName } from '@/lib/format';

/** "Market prices" panel of an upazila page. Only RetailPrice chips: these are not farmer prices. */
export default function MarketPrices({ upazilaId }) {
  const { t } = useTranslation();
  const lang = useLang();
  const prices = useRetailPrices(upazilaId);
  let body;
  if (prices.isPending) {
    body = (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  } else if (prices.isError) {
    body = <ErrorState error={prices.error} onRetry={prices.refetch} className="py-6" />;
  } else if (prices.data.items.length === 0) {
    body = <EmptyState title={t('browse.noRetailPrices')} className="py-6" />;
  } else {
    body = (
      <ul className="space-y-3">
        {prices.data.items.map((item) => (
          <li key={item.id} className="space-y-1">
            <p className="text-sm font-medium">{pickName(placeOf(item, 'crop'), lang)}</p>
            <RetailPrice
              value={item.price}
              unit={unitOf(item)}
              market={placeOf(item, 'market')}
              date={item.observed_on}
            />
          </li>
        ))}
      </ul>
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('browse.marketPrices')}</CardTitle>
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  );
}
