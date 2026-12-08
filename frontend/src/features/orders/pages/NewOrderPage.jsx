import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Hourglass, ShoppingCart } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import { Button } from '@/components/ui/button';
import { useAddresses } from '@/features/account/api';
import { useListing } from '@/features/browse/api';
import { useOrderDraft } from '@/features/chat/api';
import { usePolicies } from '@/features/policies/api';
import { useOfferOrderDraft } from '@/features/orders/api';
import OrderForm from '@/features/orders/components/OrderForm';
import { orderSource, policiesPublished, termsFrom } from '@/features/orders/orderTerms';

function OrdersOpenSoon() {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon={Hourglass}
      title={t('orders.openSoon.title')}
      description={t('orders.openSoon.help')}
      action={
        <Button asChild variant="outline" className="h-11">
          <Link to="/browse">{t('orders.openSoon.browse')}</Link>
        </Button>
      }
    />
  );
}

/** Why the order terms could not be read, in words the buyer can act on. */
function LoadError({ error, onRetry }) {
  const { t } = useTranslation();
  if (error.status === 404 && error.code !== 'OFFER_NOT_FOUND') return <NotFoundState />;
  const known = t(`chat.draftErrors.${error.code}`, { defaultValue: '' });
  if (known) {
    return (
      <EmptyState
        icon={ShoppingCart}
        title={known}
        action={
          <Button asChild variant="outline" className="h-11">
            <Link to="/browse">{t('orders.openSoon.browse')}</Link>
          </Button>
        }
      />
    );
  }
  return <ErrorState error={error} onRetry={onRetry} />;
}

/**
 * /orders/new?listing=&conversation=&offer=. One of the three names where the order starts; a chat or an offer
 * brings its terms. Delivery addresses, the policy check and the listing terms are read first, then the form shows.
 */
export default function NewOrderPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const source = orderSource(params);
  const [closed, setClosed] = useState(false);

  const listing = useListing(source.listingId, source.kind === 'listing');
  const chatDraft = useOrderDraft(source.conversationId, source.kind === 'chat');
  const offerDraft = useOfferOrderDraft(source.offerId, source.kind === 'offer');
  const query = { listing, chat: chatDraft, offer: offerDraft }[source.kind];
  const addresses = useAddresses();
  const policies = usePolicies();

  const sourceData = query?.data;
  const sourceKind = source.kind;
  const terms = useMemo(
    () => (sourceData ? termsFrom(sourceKind, sourceData) : null),
    [sourceData, sourceKind],
  );
  const deliveryAddresses = useMemo(
    () => (addresses.data ?? []).filter((a) => a.purpose !== 'pickup'),
    [addresses.data],
  );

  const backTo =
    source.kind === 'chat'
      ? `/chats/${source.conversationId}`
      : terms
        ? `/listings/${terms.listing_id}`
        : '/browse';
  const header = (
    <PageHeader title={t('orders.new.title')} subtitle={t('orders.new.subtitle')} backTo={backTo} />
  );

  let body;
  if (!source.kind) {
    body = (
      <EmptyState
        icon={ShoppingCart}
        title={t('orders.new.noSource')}
        description={t('orders.new.noSourceHelp')}
        action={
          <Button asChild className="h-11">
            <Link to="/browse">{t('orders.openSoon.browse')}</Link>
          </Button>
        }
      />
    );
  } else if (query.isError) {
    body = <LoadError error={query.error} onRetry={query.refetch} />;
  } else if (addresses.isError) {
    body = <ErrorState error={addresses.error} onRetry={addresses.refetch} />;
  } else if (query.isPending || addresses.isPending || policies.isPending) {
    body = <PageSkeleton />;
  } else if (closed || (policies.data && !policiesPublished(policies.data))) {
    body = <OrdersOpenSoon />;
  } else {
    body = (
      <OrderForm
        // A fresh form when the terms are read again (a conflict refetches them).
        key={`${source.kind}:${terms.listing_id}`}
        terms={terms}
        source={{ conversationId: source.conversationId, offerId: source.offerId }}
        addresses={deliveryAddresses}
        onPoliciesClosed={() => setClosed(true)}
      />
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {header}
      {body}
    </div>
  );
}
