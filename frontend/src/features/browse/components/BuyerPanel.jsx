import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { CheckCircle2, MessageCircle, ShoppingCart, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import EmptyState from '@/components/common/EmptyState';
import LoadingButton from '@/components/common/LoadingButton';
import Money from '@/components/common/Money';
import Quantity from '@/components/common/Quantity';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAddresses } from '@/features/account/api';
import { addressLabel } from '@/features/account/addressLabel';
import { useStartConversation } from '@/features/chat/api';
import { useDeliveryCheck, useListingAggregation } from '@/features/browse/api';
import { useLang } from '@/hooks/useLang';
import { getErrorMessage } from '@/lib/errors';
import { useAuthStore } from '@/stores/authStore';

export function DeliveryCheck({ listingId, addressId }) {
  const { t } = useTranslation();
  const check = useDeliveryCheck(listingId, addressId, true);
  if (check.isPending) return <Skeleton className="h-16 w-full" />;
  if (check.isError) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{t('browse.deliveryCheckFailed')}</AlertDescription>
      </Alert>
    );
  }
  const { supported, reasons, delivery_fee_guide: fee } = check.data;
  if (!supported) {
    return (
      <Alert variant="destructive">
        <XCircle className="size-5" aria-hidden="true" />
        <AlertTitle>{t('browse.notDelivered')}</AlertTitle>
        <AlertDescription>
          <ul>
            {reasons.map((reason) => (
              <li key={reason}>{t(`browse.reasons.${reason}`, { defaultValue: reason })}</li>
            ))}
          </ul>
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <Alert>
      <CheckCircle2 className="size-5" aria-hidden="true" />
      <AlertTitle>{t('browse.delivered')}</AlertTitle>
      {fee && (
        <AlertDescription>
          {t('browse.feeGuide')}: <Money value={fee} />. {t('browse.feeGuideNote')}
        </AlertDescription>
      )}
    </Alert>
  );
}

function Aggregation({ listingId }) {
  const { t } = useTranslation();
  const progress = useListingAggregation(listingId, true);
  if (progress.isPending) return <Skeleton className="h-12 w-full" />;
  if (progress.isError || !progress.data.applies) return null;
  const { total_kg: total, threshold_kg: threshold } = progress.data;
  // Numbers here only draw the bar; the text shows the server's strings.
  const percent = Math.min(100, (Number(total) / Number(threshold)) * 100);
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{t('browse.aggregation')}</p>
      <Progress value={percent} aria-label={t('browse.aggregation')} />
      <p className="text-sm tabular-nums text-muted-foreground">
        <Quantity value={total} unit={t('browse.kg')} /> / <Quantity value={threshold} unit={t('browse.kg')} />
      </p>
      <p className="text-sm text-muted-foreground">{t('browse.aggregationHelp')}</p>
    </div>
  );
}

/**
 * The buyer's action panel: address, delivery check, aggregation progress and the Chat and Order buttons.
 * "Chat with farmer" opens the thread (new or existing). "Order" opens the order form for this listing.
 */
export function BuyerPanel({ listingId }) {
  const { t } = useTranslation();
  const lang = useLang();
  const addresses = useAddresses();
  const navigate = useNavigate();
  const startChat = useStartConversation();
  const suspended = useAuthStore((s) => s.user?.account_status === 'suspended');
  const [chosen, setChosen] = useState('');
  const items = (addresses.data ?? []).filter((a) => a.purpose !== 'pickup');
  const addressId = chosen || items.find((a) => a.is_default)?.id || items[0]?.id || '';

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('browse.buyerPanel')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {addresses.isPending ? (
          <Skeleton className="h-11 w-full" />
        ) : items.length === 0 ? (
          <EmptyState
            title={t('browse.noAddress')}
            description={t('browse.noAddressHelp')}
            className="py-4"
            action={
              <Button asChild variant="outline" className="h-11">
                <Link to="/account/addresses">{t('browse.addAddress')}</Link>
              </Button>
            }
          />
        ) : (
          <div className="space-y-3">
            <label htmlFor="delivery-address" className="text-sm font-medium">
              {t('browse.deliverTo')}
            </label>
            <Select value={String(addressId)} onValueChange={setChosen}>
              <SelectTrigger id="delivery-address" className="h-11 w-full">
                <SelectValue placeholder={t('browse.pickAddress')} />
              </SelectTrigger>
              <SelectContent>
                {items.map((a) => (
                  <SelectItem key={a.id} value={String(a.id)}>
                    {addressLabel(a, lang)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <DeliveryCheck listingId={listingId} addressId={addressId} />
          </div>
        )}
        <Aggregation listingId={listingId} />
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
          <LoadingButton
            className="h-11 gap-2"
            variant="outline"
            pending={startChat.isPending}
            disabled={suspended}
            onClick={() =>
              startChat.mutate(listingId, {
                onSuccess: (conversation) => navigate(`/chats/${conversation.id}`),
                onError: (err) => toast.error(getErrorMessage(err, t)),
              })
            }
          >
            <MessageCircle className="size-5" aria-hidden="true" />
            {t('browse.chat')}
          </LoadingButton>
          {suspended ? (
            <Button className="h-11 gap-2" disabled>
              <ShoppingCart className="size-5" aria-hidden="true" />
              {t('browse.order')}
            </Button>
          ) : (
            <Button asChild className="h-11 gap-2">
              <Link to={`/orders/new?listing=${listingId}`}>
                <ShoppingCart className="size-5" aria-hidden="true" />
                {t('browse.order')}
              </Link>
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/** Shown to a general user in place of the buyer panel. */
export function ApplyHint() {
  const { t } = useTranslation();
  return (
    <Card>
      <CardContent className="space-y-3 pt-6">
        <p>{t('browse.applyHint')}</p>
        <Button asChild className="h-11">
          <Link to="/apply/buyer">{t('browse.applyAsBuyer')}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
