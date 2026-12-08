import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { HandCoins } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import PricePerUnit from '@/components/common/PricePerUnit';
import Quantity from '@/components/common/Quantity';
import { CardGridSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useMyOffers, useWithdrawOffer } from '@/features/demand/api';
import LinkListingDialog from '@/features/demand/components/LinkListingDialog';
import OfferForm from '@/features/demand/components/OfferForm';
import { canEditOffer, canLinkListing, canWithdrawOffer, waitingForListing } from '@/features/demand/demandRules';
import { useBuyerLabel } from '@/features/demand/requestText';
import { useLang } from '@/hooks/useLang';
import { getErrorMessage } from '@/lib/errors';
import { formatDate, pickName } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';

function OfferRow({ offer, onEdit, onWithdraw, onLink, suspended }) {
  const { t } = useTranslation();
  const lang = useLang();
  const buyerLabel = useBuyerLabel();
  const unit = offer.unit_code;
  const demand = offer.demand ?? {};
  return (
    <li>
      <Card>
        <CardContent className="space-y-3 pt-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="text-lg font-semibold">
              <Link to={`/farmer/demand-board/${offer.demand_id}`} className="hover:underline">
                {pickName({ name_bn: demand.crop_name_bn, name_en: demand.crop_name_en }, lang)}
              </Link>
            </h2>
            <StatusBadge kind="demand" value={offer.status} />
          </div>
          <p className="text-sm text-muted-foreground">{buyerLabel(demand.buyer)}</p>
          <p>
            <PricePerUnit value={offer.price_per_unit} unit={unit} />
            {' · '}
            <Quantity value={offer.quantity} unit={unit} />
          </p>
          <p className="text-sm text-muted-foreground">{t('demand.availableOn', { date: formatDate(offer.available_on, lang) })}</p>
          {offer.note && <p className="whitespace-pre-line text-sm">{offer.note}</p>}
          {offer.listing_id && (
            <p className="text-sm">
              <Link to={`/farmer/listings/${offer.listing_id}`} className="text-primary underline-offset-4 hover:underline">
                {t('demand.viewListing')}
              </Link>
            </p>
          )}
          {waitingForListing(offer) && (
            <Alert>
              <AlertDescription>{t('demand.offers.lockedNoListing')}</AlertDescription>
            </Alert>
          )}
          {offer.status === 'locked' && offer.listing_id && (
            <p className="text-sm text-muted-foreground">{t('demand.offers.lockedText')}</p>
          )}
          <div className="flex flex-wrap gap-2">
            {canLinkListing(offer) && (
              <Button className="h-11" disabled={suspended} onClick={() => onLink(offer)}>
                {t('demand.offer.link')}
              </Button>
            )}
            {canEditOffer(offer) && (
              <Button variant="outline" className="h-11" disabled={suspended} onClick={() => onEdit(offer)}>
                {t('demand.offer.edit')}
              </Button>
            )}
            {canWithdrawOffer(offer) && (
              <Button variant="outline" className="h-11" onClick={() => onWithdraw(offer)}>
                {t('demand.offer.withdraw')}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </li>
  );
}

/** /farmer/offers: my offers with status. Edit or withdraw while active; link a listing once locked with none. */
export default function MyOffersPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const offers = useMyOffers(page);
  const withdraw = useWithdrawOffer();
  const suspended = useAuthStore((s) => s.user?.account_status === 'suspended');
  const [editing, setEditing] = useState(null);
  const [withdrawing, setWithdrawing] = useState(null);
  const [linking, setLinking] = useState(null);

  function confirmWithdraw() {
    withdraw.mutate(withdrawing.id, {
      onSuccess: () => {
        toast.success(t('demand.offer.withdrawn'));
        setWithdrawing(null);
      },
      onError: (err) => {
        toast.error(getErrorMessage(err, t));
        setWithdrawing(null);
      },
    });
  }

  let body;
  if (offers.isPending) body = <CardGridSkeleton count={3} />;
  else if (offers.isError) body = <ErrorState error={offers.error} onRetry={offers.refetch} />;
  else if (offers.data.items.length === 0)
    body = (
      <EmptyState
        icon={HandCoins}
        title={t('demand.offers.mineEmpty')}
        description={t('demand.offers.mineEmptyHelp')}
        action={
          <Button asChild className="h-11">
            <Link to="/farmer/demand-board">{t('demand.board.title')}</Link>
          </Button>
        }
      />
    );
  else
    body = (
      <>
        <ul className="grid gap-4 lg:grid-cols-2">
          {offers.data.items.map((offer) => (
            <OfferRow
              key={offer.id}
              offer={offer}
              suspended={suspended}
              onEdit={setEditing}
              onWithdraw={setWithdrawing}
              onLink={setLinking}
            />
          ))}
        </ul>
        <Pagination pagination={offers.data.pagination} />
      </>
    );

  return (
    <div className="space-y-6">
      <PageHeader title={t('demand.offers.mineTitle')} subtitle={t('demand.offers.mineSubtitle')} />
      {body}

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('demand.offer.editTitle')}</DialogTitle>
          </DialogHeader>
          {editing && (
            <OfferForm
              key={editing.id}
              request={{ id: editing.demand_id, crop_id: editing.demand?.crop_id }}
              offer={editing}
              onDone={() => setEditing(null)}
              onCancel={() => setEditing(null)}
            />
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={Boolean(withdrawing)}
        onOpenChange={(open) => !open && setWithdrawing(null)}
        title={t('demand.offer.withdrawTitle')}
        description={t('demand.offer.withdrawText')}
        confirmText={t('demand.offer.withdraw')}
        destructive
        pending={withdraw.isPending}
        onConfirm={confirmWithdraw}
      />
      <LinkListingDialog offer={linking} open={Boolean(linking)} onOpenChange={(open) => !open && setLinking(null)} />
    </div>
  );
}
