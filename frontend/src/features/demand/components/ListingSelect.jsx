import { useTranslation } from 'react-i18next';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useMyListings } from '@/features/listings/api';
import { linkableListings } from '@/features/demand/demandRules';
import { useLang } from '@/hooks/useLang';
import { formatDate, formatPricePerUnit, pickName } from '@/lib/format';

const NONE = '__none__';

/**
 * The farmer's own approved listings of the requested crop. `value` is a listing id or ''. With `allowNone` the first
 * choice is "no listing". Only the first page of listings is read.
 */
export default function ListingSelect({ id, value, onChange, cropId, allowNone = true, disabled }) {
  const { t } = useTranslation();
  const lang = useLang();
  const listings = useMyListings(1);
  const options = linkableListings(listings.data?.items, cropId);
  const label = (listing) =>
    [
      pickName({ name_bn: listing.crop_name_bn, name_en: listing.crop_name_en }, lang),
      listing.asking_price ? formatPricePerUnit(listing.asking_price, listing.unit_code, lang) : t('browse.priceOnRequest'),
      formatDate(listing.availability_date, lang),
    ].join(' · ');
  return (
    <div className="space-y-2">
      <Select
        value={value || (allowNone ? NONE : '')}
        onValueChange={(next) => onChange(next === NONE ? '' : next)}
        disabled={disabled || listings.isPending}
      >
        <SelectTrigger id={id} className="h-11 w-full">
          <SelectValue placeholder={t('demand.offer.pickListing')} />
        </SelectTrigger>
        <SelectContent>
          {allowNone && <SelectItem value={NONE}>{t('demand.offer.noListing')}</SelectItem>}
          {options.map((listing) => (
            <SelectItem key={listing.id} value={String(listing.id)}>
              {label(listing)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {!listings.isPending && options.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('demand.offer.noLinkable')}</p>
      )}
    </div>
  );
}
