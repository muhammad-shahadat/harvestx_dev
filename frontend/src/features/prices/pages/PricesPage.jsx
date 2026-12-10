import { Link } from 'react-router';
import { TrendingUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { PageSkeleton } from '@/components/common/Skeletons';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import PriceFigure from '@/features/prices/components/PriceFigure';
import { usePriceGaps } from '@/features/prices/api';
import { placeOf } from '@/features/browse/listingFields';
import { useLang } from '@/hooks/useLang';
import { pickName } from '@/lib/format';
import { useSearchParams } from 'react-router';

/** /prices: per crop, the farm-gate, Dhaka retail and HarvestX median price per kg, each with source and date. */
export default function PricesPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const [params] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const gaps = usePriceGaps(page);

  let body;
  if (gaps.isPending) body = <PageSkeleton />;
  else if (gaps.isError) body = <ErrorState error={gaps.error} onRetry={gaps.refetch} />;
  else if (gaps.data.items.length === 0) body = <EmptyState icon={TrendingUp} title={t('prices.empty')} />;
  else
    body = (
      <div className="space-y-6">
        <div className="grid gap-4 md:grid-cols-2">
          {gaps.data.items.map((item) => (
            <Card key={item.crop_id}>
              <CardHeader>
                <CardTitle className="text-lg">
                  <Link to={`/prices/${item.crop_id}`} className="text-primary underline-offset-4 hover:underline">
                    {pickName(placeOf(item, 'crop'), lang)}
                  </Link>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <PriceFigure kind="farmGate" figure={item.farm_gate} />
                <PriceFigure kind="dhakaRetail" figure={item.dhaka_retail} />
                <PriceFigure kind="harvestx" figure={item.harvestx} />
              </CardContent>
            </Card>
          ))}
        </div>
        <Pagination pagination={gaps.data.pagination} />
      </div>
    );

  return (
    <div className="space-y-6">
      <PageHeader title={t('prices.title')} subtitle={t('prices.subtitle')} backTo="/browse" />
      {body}
    </div>
  );
}
