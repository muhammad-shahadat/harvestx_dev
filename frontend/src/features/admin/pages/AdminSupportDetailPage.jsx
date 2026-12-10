import { Link, useParams } from 'react-router';
import { Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ErrorState from '@/components/common/ErrorState';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { SupportManageCard, SupportRequesterLine, SupportStaffThread } from '@/features/admin/components/SupportStaffPanel';
import { useSupportRequest } from '@/features/support/api';
import SupportReplyForm from '@/features/support/components/SupportReplyForm';
import { isApiError } from '@/lib/errors';

/** /admin/support/:id: who asked, the thread, status and assignee, and the reply box (not shown once the request is closed). */
export default function AdminSupportDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const query = useSupportRequest(id);

  if (query.isPending) return <PageSkeleton />;
  if (query.isError) {
    if (isApiError(query.error) && query.error.status === 404) return <NotFoundState />;
    return <ErrorState error={query.error} onRetry={query.refetch} />;
  }
  const request = query.data;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title={request.subject}
        backTo="/admin/support"
        badge={<StatusBadge kind="support" value={request.status} />}
        subtitle={
          request.order_id ? (
            <Link to={`/admin/orders/${request.order_id}`} className="underline">
              {t('orders.card.number')} {request.order_number}
            </Link>
          ) : undefined
        }
      />
      <SupportRequesterLine request={request} />
      <SupportManageCard request={request} />
      <SupportStaffThread request={request} />
      {request.status === 'closed' ? (
        <Alert role="status">
          <Info aria-hidden="true" />
          <AlertDescription>{t('adminPayouts.support.closed')}</AlertDescription>
        </Alert>
      ) : (
        <SupportReplyForm requestId={request.id} />
      )}
    </div>
  );
}
