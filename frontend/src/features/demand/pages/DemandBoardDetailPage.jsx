import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Flag } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ErrorState from '@/components/common/ErrorState';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useDemandRequest, useMyOffers } from '@/features/demand/api';
import OfferForm from '@/features/demand/components/OfferForm';
import RequestFacts from '@/features/demand/components/RequestFacts';
import { canMakeOffer, liveOfferOn, requestStatus } from '@/features/demand/demandRules';
import ReportDialog from '@/features/reports/components/ReportDialog';

/**
 * /farmer/demand-board/:id: the request and "Make an offer". The offer form is hidden when I already have a live
 * offer on this request (the server allows one; a 409 from a second tab is shown on the form).
 */
export default function DemandBoardDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const request = useDemandRequest(id);
  const mine = useMyOffers(1, 100);
  const [reporting, setReporting] = useState(false);

  if (request.isPending || mine.isPending) return <PageSkeleton />;
  if (request.isError) {
    if (request.error.status === 404) return <NotFoundState />;
    return <ErrorState error={request.error} onRetry={request.refetch} />;
  }
  if (mine.isError) return <ErrorState error={mine.error} onRetry={mine.refetch} />;

  const data = request.data;
  const myOffer = liveOfferOn(mine.data.items, data.id);
  const status = requestStatus(data);

  let action;
  if (myOffer) {
    action = (
      <Alert>
        <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
          {t('demand.board.alreadyOffered')}
          <Button asChild variant="outline" className="h-11">
            <Link to="/farmer/offers">{t('demand.board.seeMyOffers')}</Link>
          </Button>
        </AlertDescription>
      </Alert>
    );
  } else if (canMakeOffer(data, myOffer)) {
    action = (
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t('demand.offer.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          <OfferForm request={data} />
        </CardContent>
      </Card>
    );
  } else {
    action = (
      <Alert>
        <AlertDescription>{t('demand.board.notOpen')}</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('demand.detail.title')}
        backTo="/farmer/demand-board"
        badge={<StatusBadge kind="demand" value={status} />}
        actions={
          <Button variant="outline" className="h-11 gap-2" onClick={() => setReporting(true)}>
            <Flag className="size-5" aria-hidden="true" />
            {t('demand.report')}
          </Button>
        }
      />
      <Card>
        <CardContent className="pt-6">
          <RequestFacts request={data} showBuyer />
        </CardContent>
      </Card>
      {action}
      <ReportDialog open={reporting} onOpenChange={setReporting} targetType="demand_request" targetId={data.id} />
    </div>
  );
}
