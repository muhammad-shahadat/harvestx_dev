import { useState } from 'react';
import { useParams } from 'react-router';
import { Flag, MoreVertical } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ErrorState from '@/components/common/ErrorState';
import KeyValueList from '@/components/common/KeyValueList';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import PhotoGallery from '@/components/common/PhotoGallery';
import PricePerUnit from '@/components/common/PricePerUnit';
import Quantity from '@/components/common/Quantity';
import { PageSkeleton } from '@/components/common/Skeletons';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useListing } from '@/features/browse/api';
import { ApplyHint, BuyerPanel } from '@/features/browse/components/BuyerPanel';
import VerifiedFarmerBadge from '@/features/browse/components/VerifiedFarmerBadge';
import { placeOf, unitOf } from '@/features/browse/listingFields';
import ReportDialog from '@/features/reports/components/ReportDialog';
import { useLang } from '@/hooks/useLang';
import { ROLES } from '@/lib/constants';
import { isApiError } from '@/lib/errors';
import { formatDate, formatQuantity, pickName } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';

/** /listings/:id: gallery, facts, farmer's public name and, for a buyer, the action panel. */
export default function ListingDetailPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const { id } = useParams();
  const role = useAuthStore((s) => s.user?.role);
  const listing = useListing(id);
  const [reporting, setReporting] = useState(false);

  if (listing.isPending) return <PageSkeleton />;
  if (listing.isError) {
    if (isApiError(listing.error) && listing.error.status === 404) return <NotFoundState />;
    return <ErrorState error={listing.error} onRetry={listing.refetch} />;
  }

  const data = listing.data;
  const unit = unitOf(data);
  const crop = pickName(placeOf(data, 'crop'), lang);
  const place = [pickName(placeOf(data, 'upazila'), lang), pickName(placeOf(data, 'district'), lang)]
    .filter(Boolean)
    .join(', ');
  const farmerPlace = [
    pickName(placeOf(data.farmer, 'upazila'), lang),
    pickName(placeOf(data.farmer, 'district'), lang),
  ]
    .filter(Boolean)
    .join(', ');
  const packaging = data.packaging
    .map((p) => `${t(`browse.packagingTypes.${p.packaging_type}`, { defaultValue: p.packaging_type })} · ${formatQuantity(p.weight_kg, t('browse.kg'), lang)}`)
    .join(', ');

  return (
    <div className="space-y-6">
      <PageHeader
        title={crop}
        subtitle={data.variety || undefined}
        backTo="/browse"
        actions={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" className="size-11" aria-label={t('browse.moreActions')}>
                <MoreVertical className="size-5" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem className="min-h-11" onSelect={() => setReporting(true)}>
                <Flag className="size-5" aria-hidden="true" />
                {t('browse.report')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <PhotoGallery photos={data.photos} alt={crop} />
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t('browse.details')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-xl">
                {data.asking_price === null ? (
                  <span className="text-muted-foreground">{t('browse.priceOnRequest')}</span>
                ) : (
                  <PricePerUnit value={data.asking_price} unit={unit} />
                )}
              </p>
              <KeyValueList
                items={[
                  { label: t('browse.available'), value: <Quantity value={data.available_quantity} unit={unit} /> },
                  { label: t('browse.minOrder'), value: <Quantity value={data.min_purchase_quantity} unit={unit} /> },
                  {
                    label: t('browse.grade'),
                    value: data.farmer_grade ? `${data.farmer_grade} (${t('browse.gradeByFarmer')})` : '',
                  },
                  { label: t('browse.harvestDate'), value: formatDate(data.availability_date, lang) },
                  { label: t('browse.packaging'), value: packaging },
                  { label: t('browse.location'), value: [data.pickup_area, place].filter(Boolean).join(' · ') },
                ]}
              />
              {data.description && <p className="whitespace-pre-line text-base">{data.description}</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t('browse.farmer')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium">{data.farmer.full_name}</p>
                <VerifiedFarmerBadge show={data.farmer.verified} />
              </div>
              {farmerPlace && <p className="text-sm text-muted-foreground">{farmerPlace}</p>}
            </CardContent>
          </Card>
        </div>
        <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
          {role === ROLES.BUYER && <BuyerPanel listingId={data.id} />}
          {role === ROLES.GENERAL_USER && data.apply_hint === 'APPLY_AS_BUYER' && <ApplyHint />}
        </aside>
      </div>
      <ReportDialog open={reporting} onOpenChange={setReporting} targetType="listing" targetId={data.id} />
    </div>
  );
}
