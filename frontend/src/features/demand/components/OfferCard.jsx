import { Link } from 'react-router';
import { BadgeCheck, MessageCircle, ShoppingCart } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import LoadingButton from '@/components/common/LoadingButton';
import PricePerUnit from '@/components/common/PricePerUnit';
import Quantity from '@/components/common/Quantity';
import StatusBadge from '@/components/common/StatusBadge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { canOrderFromOffer, waitingForListing } from '@/features/demand/demandRules';
import { useLang } from '@/hooks/useLang';
import { formatDate } from '@/lib/format';

/**
 * An offer on the buyer's request: the farmer's public name, price, quantity, the linked listing, and the buttons.
 * "Chat" starts (or opens) the chat and locks the offer; "Order" shows only when a listing is linked.
 */
export default function OfferCard({ offer, onChat, chatPending, suspended }) {
  const { t } = useTranslation();
  const lang = useLang();
  const unit = { name_bn: offer.unit_name_bn, name_en: offer.unit_name_en };
  const withdrawn = offer.status === 'withdrawn';
  return (
    <li>
      <Card>
        <CardContent className="space-y-3 pt-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
              {offer.farmer?.full_name}
              {offer.farmer?.is_verified_farmer && (
                <Badge variant="success" className="gap-1">
                  <BadgeCheck className="size-4" aria-hidden="true" />
                  {t('browse.verified')}
                </Badge>
              )}
            </h3>
            <StatusBadge kind="demand" value={offer.status} />
          </div>
          <p>
            <PricePerUnit value={offer.price_per_unit} unit={unit} />
            {' · '}
            <Quantity value={offer.quantity} unit={unit} />
          </p>
          <p className="text-sm text-muted-foreground">{t('demand.availableOn', { date: formatDate(offer.available_on, lang) })}</p>
          {offer.note && <p className="whitespace-pre-line text-sm">{offer.note}</p>}
          {offer.listing_id && (
            <p className="text-sm">
              <Link to={`/listings/${offer.listing_id}`} className="text-primary underline-offset-4 hover:underline">
                {t('demand.viewListing')}
              </Link>
              {offer.listing && !offer.listing.is_live && (
                <span className="ms-2 text-muted-foreground">{t('demand.listingNotLive')}</span>
              )}
            </p>
          )}
          {waitingForListing(offer) && (
            <Alert>
              <AlertDescription>{t('demand.waitingForListing')}</AlertDescription>
            </Alert>
          )}
          {!withdrawn && (
            <div className="flex flex-wrap gap-2">
              <LoadingButton variant="outline" className="h-11 gap-2" pending={chatPending} disabled={suspended} onClick={() => onChat(offer)}>
                <MessageCircle className="size-5" aria-hidden="true" />
                {t('demand.chat')}
              </LoadingButton>
              {canOrderFromOffer(offer) && (
                suspended ? (
                  <Button className="h-11 gap-2" disabled>
                    <ShoppingCart className="size-5" aria-hidden="true" />
                    {t('demand.order')}
                  </Button>
                ) : (
                  <Button asChild className="h-11 gap-2">
                    <Link to={`/orders/new?offer=${offer.id}`}>
                      <ShoppingCart className="size-5" aria-hidden="true" />
                      {t('demand.order')}
                    </Link>
                  </Button>
                )
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </li>
  );
}
