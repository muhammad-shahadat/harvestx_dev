import { Link, useSearchParams } from 'react-router';
import { ClipboardList, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { CardGridSkeleton } from '@/components/common/Skeletons';
import { Button } from '@/components/ui/button';
import { useMyDemandRequests } from '@/features/demand/api';
import DemandRequestCard from '@/features/demand/components/DemandRequestCard';

/** /buyer/demand-requests: the buyer's own requests with status and offer count. */
export default function DemandRequestsPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const requests = useMyDemandRequests(page);
  const newButton = (
    <Button asChild className="h-11 gap-2">
      <Link to="/buyer/demand-requests/new">
        <Plus className="size-5" aria-hidden="true" />
        {t('demand.post')}
      </Link>
    </Button>
  );

  let body;
  if (requests.isPending) body = <CardGridSkeleton count={4} />;
  else if (requests.isError) body = <ErrorState error={requests.error} onRetry={requests.refetch} />;
  else if (requests.data.items.length === 0)
    body = <EmptyState icon={ClipboardList} title={t('demand.mine.empty')} description={t('demand.mine.emptyHelp')} action={newButton} />;
  else
    body = (
      <>
        <ul className="grid gap-4 lg:grid-cols-2">
          {requests.data.items.map((request) => (
            <DemandRequestCard key={request.id} request={request} to={`/buyer/demand-requests/${request.id}`} showOffers />
          ))}
        </ul>
        <Pagination pagination={requests.data.pagination} />
      </>
    );

  return (
    <div className="space-y-6">
      <PageHeader title={t('demand.mine.title')} subtitle={t('demand.mine.subtitle')} actions={newButton} />
      {body}
    </div>
  );
}
