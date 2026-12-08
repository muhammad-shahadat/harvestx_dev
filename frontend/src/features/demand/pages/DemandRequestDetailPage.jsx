import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { CardGridSkeleton, PageSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useCloseDemandRequest, useDemandRequest, useOffersOnRequest, useStartOfferChat } from '@/features/demand/api';
import OfferCard from '@/features/demand/components/OfferCard';
import RequestFacts from '@/features/demand/components/RequestFacts';
import { isRequestOpen, requestStatus } from '@/features/demand/demandRules';
import { getErrorMessage } from '@/lib/errors';
import { useAuthStore } from '@/stores/authStore';

function Offers({ id }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const offers = useOffersOnRequest(id, page);
  const startChat = useStartOfferChat();
  const suspended = useAuthStore((s) => s.user?.account_status === 'suspended');
  const [chatOffer, setChatOffer] = useState(null);

  function chat(offer) {
    setChatOffer(offer.id);
    startChat.mutate(offer.id, {
      onSuccess: (conversation) => navigate(`/chats/${conversation.id}`),
      onError: (err) => toast.error(getErrorMessage(err, t)),
    });
  }

  if (offers.isPending) return <CardGridSkeleton count={2} />;
  if (offers.isError) return <ErrorState error={offers.error} onRetry={offers.refetch} />;
  if (offers.data.items.length === 0) return <EmptyState title={t('demand.offers.empty')} description={t('demand.offers.emptyHelp')} />;
  return (
    <>
      <ul className="grid gap-4 lg:grid-cols-2">
        {offers.data.items.map((offer) => (
          <OfferCard
            key={offer.id}
            offer={offer}
            onChat={chat}
            chatPending={startChat.isPending && chatOffer === offer.id}
            suspended={suspended}
          />
        ))}
      </ul>
      <Pagination pagination={offers.data.pagination} />
    </>
  );
}

/** /buyer/demand-requests/:id: the request, its offers, and closing it. */
export default function DemandRequestDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const request = useDemandRequest(id);
  const close = useCloseDemandRequest();
  const [confirming, setConfirming] = useState(false);

  if (request.isPending) return <PageSkeleton />;
  if (request.isError) {
    if (request.error.status === 404) return <NotFoundState />;
    return <ErrorState error={request.error} onRetry={request.refetch} />;
  }
  const data = request.data;
  const open = isRequestOpen(data);

  function confirmClose() {
    close.mutate(id, {
      onSuccess: () => {
        toast.success(t('demand.closed'));
        setConfirming(false);
      },
      onError: (err) => {
        toast.error(getErrorMessage(err, t));
        setConfirming(false);
      },
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('demand.detail.title')}
        backTo="/buyer/demand-requests"
        badge={<StatusBadge kind="demand" value={requestStatus(data)} />}
        actions={
          open && (
            <Button variant="outline" className="h-11" onClick={() => setConfirming(true)}>
              {t('demand.close')}
            </Button>
          )
        }
      />
      <Card>
        <CardContent className="pt-6">
          <RequestFacts request={data} />
        </CardContent>
      </Card>
      <section className="space-y-4">
        <h2 className="text-lg font-semibold">{t('demand.offers.title')}</h2>
        <Offers id={id} />
      </section>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('demand.closeTitle')}
        description={t('demand.closeText')}
        confirmText={t('demand.close')}
        pending={close.isPending}
        onConfirm={confirmClose}
      />
    </div>
  );
}
