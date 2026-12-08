import { Link } from 'react-router';
import { ExternalLink, Flag, MoreVertical, ShieldBan } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import PricePerUnit from '@/components/common/PricePerUnit';
import Quantity from '@/components/common/Quantity';
import StatusBadge from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import VerifiedFarmerBadge from '@/features/browse/components/VerifiedFarmerBadge';
import { partyName } from '@/features/chat/messages';
import { useUnitFor } from '@/features/listings/unitLookup';
import { useLang } from '@/hooks/useLang';
import { pickName } from '@/lib/format';

/** Top of a thread: who you are talking to, what about (the listing or offer), and the report / block menu. */
export default function ConversationHeader({ conversation, onReportUser, onBlockUser }) {
  const { t } = useTranslation();
  const lang = useLang();
  const unitFor = useUnitFor();
  const { counterpart, listing, offer } = conversation;
  const crop = pickName({ name_bn: conversation.crop_name_bn, name_en: conversation.crop_name_en }, lang);

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-semibold">{partyName(counterpart)}</h1>
              <VerifiedFarmerBadge show={counterpart.is_verified_farmer} />
            </div>
            <p className="text-sm text-muted-foreground">
              {offer ? t('chat.aboutOffer', { crop }) : t('chat.aboutListing', { crop })}
            </p>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" className="size-11 shrink-0" aria-label={t('chat.moreActions')}>
                <MoreVertical className="size-5" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem className="min-h-11" onSelect={onReportUser}>
                <Flag className="size-5" aria-hidden="true" />
                {t('chat.reportUser')}
              </DropdownMenuItem>
              {!conversation.blocked_by_me && (
                <DropdownMenuItem className="min-h-11" variant="destructive" onSelect={onBlockUser}>
                  <ShieldBan className="size-5" aria-hidden="true" />
                  {t('chat.blockUser')}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {offer && (
          <p className="flex flex-wrap items-center gap-x-2 text-sm">
            <span className="text-muted-foreground">{t('chat.offerTerms')}</span>
            <Quantity value={offer.quantity} unit={unitFor(offer)} />
            <span aria-hidden="true">·</span>
            <PricePerUnit value={offer.price_per_unit} unit={unitFor(offer)} />
            <StatusBadge kind="demand" value={offer.status} />
          </p>
        )}

        {listing &&
          (listing.is_live ? (
            <Button asChild variant="outline" className="h-11 gap-2">
              <Link to={`/listings/${listing.id}`}>
                <ExternalLink className="size-5" aria-hidden="true" />
                {t('chat.viewListing')}
              </Link>
            </Button>
          ) : (
            <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <StatusBadge kind="listing" value={listing.status} />
              {t('chat.listingNotLive')}
            </p>
          ))}
      </CardContent>
    </Card>
  );
}
