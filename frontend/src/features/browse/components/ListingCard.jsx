import { Link } from 'react-router';
import { ImageOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import PricePerUnit from '@/components/common/PricePerUnit';
import Quantity from '@/components/common/Quantity';
import { Card, CardContent } from '@/components/ui/card';
import { placeOf, unitOf } from '@/features/browse/listingFields';
import { useLang } from '@/hooks/useLang';
import { pickName } from '@/lib/format';
import VerifiedFarmerBadge from '@/features/browse/components/VerifiedFarmerBadge';

/** One listing in the grid: photo 4:3, crop, variety, price (or "price on request"), stock, place. */
export default function ListingCard({ listing }) {
  const { t } = useTranslation();
  const lang = useLang();
  const crop = pickName(placeOf(listing, 'crop'), lang);
  const place = [pickName(placeOf(listing, 'upazila'), lang), pickName(placeOf(listing, 'district'), lang)]
    .filter(Boolean)
    .join(', ');
  return (
    <Card className="overflow-hidden py-0 transition-shadow focus-within:ring-2 focus-within:ring-ring hover:shadow-md">
      <Link to={`/listings/${listing.id}`} className="block focus-visible:outline-none">
        {listing.cover_photo_url ? (
          <img
            src={listing.cover_photo_url}
            alt=""
            loading="lazy"
            className="aspect-[4/3] w-full object-cover"
          />
        ) : (
          <div className="flex aspect-[4/3] w-full items-center justify-center bg-muted text-muted-foreground">
            <ImageOff className="size-8" aria-hidden="true" />
          </div>
        )}
        <CardContent className="space-y-1.5 py-4">
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-lg font-semibold leading-tight">{crop}</h3>
            <VerifiedFarmerBadge show />
          </div>
          {listing.variety && <p className="text-sm text-muted-foreground">{listing.variety}</p>}
          <p className="text-base">
            {listing.asking_price === null ? (
              <span className="text-muted-foreground">{t('browse.priceOnRequest')}</span>
            ) : (
              <PricePerUnit value={listing.asking_price} unit={unitOf(listing)} />
            )}
          </p>
          <p className="text-sm text-muted-foreground">
            {t('browse.available')}: <Quantity value={listing.available_quantity} unit={unitOf(listing)} />
          </p>
          {place && <p className="text-sm text-muted-foreground">{place}</p>}
        </CardContent>
      </Link>
    </Card>
  );
}
