import { Link, useParams } from 'react-router';
import { Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ErrorState from '@/components/common/ErrorState';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useSupportRequest } from '@/features/support/api';
import SupportReplyForm from '@/features/support/components/SupportReplyForm';
import SupportThread from '@/features/support/components/SupportThread';
import { isApiError } from '@/lib/errors';

/** /support/:id: the thread of one request (staff replies are marked "HarvestX support") and the reply box. */
export default function SupportDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const query = useSupportRequest(id);

  if (query.isPending) return <PageSkeleton />;
  if (query.isError) {
    if (isApiError(query.error) && query.error.status === 404) return <NotFoundState />;
    return <ErrorState error={query.error} onRetry={query.refetch} />;
  }
  const request = query.data;
  const closed = request.status === 'closed';

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title={request.subject}
        backTo="/support"
        badge={<StatusBadge kind="support" value={request.status} />}
        subtitle={
          request.order_id ? (
            <Link to={`/orders/${request.order_id}`} className="underline">
              {t('orders.card.number')} {request.order_number}
            </Link>
          ) : undefined
        }
      />
      <SupportThread request={request} />
      {closed ? (
        <Alert role="status">
          <Info aria-hidden="true" />
          <AlertDescription className="space-y-3">
            <p>{t('support.closed')}</p>
            <Button asChild variant="outline" className="h-11">
              <Link to="/support/new">{t('support.new')}</Link>
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <SupportReplyForm requestId={request.id} />
      )}
    </div>
  );
}
