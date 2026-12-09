import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Ban, Check, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import Money from '@/components/common/Money';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import ReasonDialog from '@/components/common/ReasonDialog';
import StatusBadge from '@/components/common/StatusBadge';
import { TableSkeleton } from '@/components/common/Skeletons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import ApproveCancellationDialog from '@/features/admin/components/money/ApproveCancellationDialog';
import { useCancellationRequests, useRejectCancellation } from '@/features/admin/moneyApi';
import { CANCELLATION_STATUSES } from '@/features/admin/moneySchemas';
import { useErrorMessage } from '@/features/admin/useErrorMessage';

const PAGE_SIZE = 20;

/** /admin/cancellation-requests: the queue of asks to cancel a paid order, oldest first. Tabs by status; page in the URL. */
export default function AdminCancellationRequestsPage() {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const [params, setParams] = useSearchParams();
  const status = CANCELLATION_STATUSES.includes(params.get('status')) ? params.get('status') : 'pending';
  const list = useCancellationRequests({ status, page: Number(params.get('page')) || 1, limit: PAGE_SIZE });
  const reject = useRejectCancellation();
  const [approving, setApproving] = useState(null);
  const [rejecting, setRejecting] = useState(null);

  function onTab(next) {
    setParams(next === 'pending' ? {} : { status: next }, { replace: true });
  }

  async function doReject(note) {
    try {
      await reject.mutateAsync({ id: rejecting.id, note });
      setRejecting(null);
      toast.success(t('adminMoney.cancellations.rejected'));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  let body;
  if (list.isPending) body = <TableSkeleton columns={4} />;
  else if (list.isError) body = <ErrorState error={list.error} onRetry={list.refetch} />;
  else if (list.data.items.length === 0) {
    body = <EmptyState icon={Ban} title={t('adminMoney.cancellations.emptyTitle')} description={t('adminMoney.cancellations.emptyText')} />;
  } else {
    body = (
      <ul className="space-y-3">
        {list.data.items.map((request) => (
          <li key={request.id}>
            <Card>
              <CardContent className="space-y-3 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link to={`/admin/orders/${request.order_id}`} className="font-semibold text-primary underline-offset-4 hover:underline">
                    {request.order_number}
                  </Link>
                  <span className="flex flex-wrap items-center gap-2">
                    <Badge variant={request.status === 'pending' ? 'warning' : request.status === 'approved' ? 'success' : 'danger'}>
                      {t(`adminMoney.cancellations.status.${request.status}`)}
                    </Badge>
                    <StatusBadge kind="order" value={request.order_status} />
                    <StatusBadge kind="payment" value={request.payment_status} />
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {t('adminMoney.cancellations.askedBy', { who: t(`adminMoney.cancellations.role.${request.requested_by_role}`) })} ·{' '}
                  <DateTime value={request.created_at} />
                </p>
                <p className="whitespace-pre-wrap break-words">{request.reason}</p>
                <p className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                  <span>
                    {t('adminMoney.cancellations.paid')} <Money value={request.paid_total} className="font-semibold" />
                  </span>
                  <span>
                    {t('adminMoney.cancellations.orderTotal')} <Money value={request.total_payable} />
                  </span>
                </p>
                {request.decision_note && (
                  <p className="rounded-md bg-muted p-3 text-sm">
                    <span className="font-medium">{t('adminMoney.cancellations.decision')}:</span> {request.decision_note}
                  </p>
                )}
                {request.status === 'pending' && (
                  <div className="flex flex-wrap gap-2">
                    <Button className="h-11" onClick={() => setApproving(request)}>
                      <Check className="size-5" aria-hidden="true" />
                      {t('adminMoney.cancellations.approve')}
                    </Button>
                    <Button variant="outline" className="h-11" onClick={() => setRejecting(request)}>
                      <X className="size-5" aria-hidden="true" />
                      {t('adminMoney.cancellations.reject')}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t('adminMoney.cancellations.title')} subtitle={t('adminMoney.cancellations.subtitle')} />
      <Tabs value={status} onValueChange={onTab}>
        <TabsList className="h-auto w-max">
          {CANCELLATION_STATUSES.map((value) => (
            <TabsTrigger key={value} value={value} className="min-h-11 px-3">
              {t(`adminMoney.cancellations.status.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {body}
      <Pagination pagination={list.data?.pagination} />
      {approving && (
        <ApproveCancellationDialog open onOpenChange={(next) => !next && setApproving(null)} request={approving} />
      )}
      <ReasonDialog
        open={Boolean(rejecting)}
        onOpenChange={(next) => !next && setRejecting(null)}
        title={t('adminMoney.cancellations.rejectTitle', { number: rejecting?.order_number })}
        description={t('adminMoney.cancellations.rejectText')}
        confirmText={t('adminMoney.cancellations.reject')}
        reasonLabel={t('adminMoney.note')}
        pending={reject.isPending}
        onConfirm={doReject}
      />
    </div>
  );
}
