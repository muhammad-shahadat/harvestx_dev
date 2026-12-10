import { Link } from 'react-router';
import { Sprout } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import PricePerUnit from '@/components/common/PricePerUnit';
import Quantity from '@/components/common/Quantity';
import StatusBadge from '@/components/common/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useLang } from '@/hooks/useLang';
import { formatDate, pickName } from '@/lib/format';

/**
 * One of the farmer's own listings. The list gives no photo, so the card shows an icon.
 * Quick actions are links only; changes of state are made on the detail page.
 */
export default function FarmerListingCard({ listing, unit }) {
  const { t } = useTranslation();
  const lang = useLang();
  const crop = pickName({ name_bn: listing.crop_name_bn, name_en: listing.crop_name_en }, lang);
  return (
    <Card className="py-0">
      <CardContent className="space-y-3 py-4">
        <div className="flex items-start gap-3">
          <div
            className="flex size-14 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
            aria-hidden="true"
          >
            <Sprout className="size-7" />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-semibold leading-tight">{crop}</h3>
              <StatusBadge kind="listing" value={listing.status} />
            </div>
            {listing.variety && <p className="text-sm text-muted-foreground">{listing.variety}</p>}
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted-foreground">{t('farmerListings.price')}</dt>
          <dd className="text-end">
            {listing.asking_price === null ? (
              <span className="text-muted-foreground">{t('farmerListings.priceNotSet')}</span>
            ) : (
              <PricePerUnit value={listing.asking_price} unit={unit} />
            )}
          </dd>
          <dt className="text-muted-foreground">{t('farmerListings.stock')}</dt>
          <dd className="flex flex-wrap items-center justify-end gap-2">
            <Quantity value={listing.available_quantity} unit={unit} />
            {listing.out_of_stock && <Badge variant="neutral">{t('farmerListings.outOfStock')}</Badge>}
          </dd>
          {listing.availability_date && (
            <>
              <dt className="text-muted-foreground">{t('farmerListings.availableFrom')}</dt>
              <dd className="text-end">{formatDate(listing.availability_date, lang)}</dd>
            </>
          )}
        </dl>
        <div className="flex gap-2">
          <Button asChild variant="outline" className="h-11 flex-1">
            <Link to={`/farmer/listings/${listing.id}`}>{t('farmerListings.open')}</Link>
          </Button>
          {listing.status === 'live' && (
            <Button asChild variant="ghost" className="h-11">
              <Link to={`/listings/${listing.id}`}>{t('farmerListings.viewPublic')}</Link>
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
