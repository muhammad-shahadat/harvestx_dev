import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { CircleAlert, CircleCheck, Plus, RefreshCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import FilterBar from '@/components/common/FilterBar';
import Money from '@/components/common/Money';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { TableSkeleton } from '@/components/common/Skeletons';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import CreateRefundDialog from '@/features/admin/components/money/CreateRefundDialog';
import RefundCard from '@/features/admin/components/money/RefundCard';
import { useAdminRefunds, useApproveRefund, useProcessRefund } from '@/features/admin/moneyApi';
import { REFUND_CATEGORIES, REFUND_STATUSES } from '@/features/admin/moneySchemas';
import { useErrorMessage } from '@/features/admin/useErrorMessage';

const PAGE_SIZE = 20;

/**
 * /admin/refunds: tabs by status, a category filter, "create refund", and for each refund the next step: approve, then
 * process. Process asks the payment gateway: the answer (processed, failed, still pending) is shown as the server gave it,
 * and a request that errors is NOT sent again by the page: the list is read again and the admin decides.
 */
export default function AdminRefundsPage() {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const [params, setParams] = useSearchParams();
  const status = REFUND_STATUSES.includes(params.get('status')) ? params.get('status') : '';
  const list = useAdminRefunds({
    status: status || undefined,
    category: params.get('category') || undefined,
    page: Number(params.get('page')) || 1,
    limit: PAGE_SIZE,
  });
  const approve = useApproveRefund();
  const process = useProcessRefund();
  const [creating, setCreating] = useState(false);
  const [approving, setApproving] = useState(null);
  const [processing, setProcessing] = useState(null);
  const [outcome, setOutcome] = useState(null); // { kind: 'result' | 'error', ... }

  function onTab(next) {
    const copy = new URLSearchParams(params);
    if (next === 'all') copy.delete('status');
    else copy.set('status', next);
    copy.delete('page');
    setParams(copy, { replace: true });
  }

  async function doApprove() {
    try {
      await approve.mutateAsync({ id: approving.id });
      setApproving(null);
      toast.success(t('adminMoney.refunds.approved'));
    } catch (err) {
      toast.error(errorMessage(err));
      setApproving(null);
    }
  }

  async function doProcess() {
    const refund = processing;
    setOutcome(null);
    try {
      const result = await process.mutateAsync(refund.id);
      setOutcome({ kind: 'result', outcome: result.outcome, refund: result.refund ?? refund });
    } catch (err) {
      setOutcome({ kind: 'error', refund, message: errorMessage(err) });
    }
    setProcessing(null);
  }

  let body;
  if (list.isPending) body = <TableSkeleton columns={4} />;
  else if (list.isError) body = <ErrorState error={list.error} onRetry={list.refetch} />;
  else if (list.data.items.length === 0) {
    body = <EmptyState icon={RefreshCcw} title={t('adminMoney.refunds.emptyTitle')} description={t('adminMoney.refunds.emptyText')} />;
  } else {
    body = (
      <ul className="space-y-3">
        {list.data.items.map((refund) => (
          <li key={refund.id}>
            <RefundCard refund={refund} onApprove={setApproving} onProcess={setProcessing} />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('adminMoney.refunds.title')}
        subtitle={t('adminMoney.refunds.subtitle')}
        actions={
          <Button className="h-11" onClick={() => setCreating(true)}>
            <Plus className="size-5" aria-hidden="true" />
            {t('adminMoney.refunds.create')}
          </Button>
        }
      />
      <Tabs value={status || 'all'} onValueChange={onTab}>
        <TabsList className="h-auto w-max">
          {['all', ...REFUND_STATUSES].map((value) => (
            <TabsTrigger key={value} value={value} className="min-h-11 px-3">
              {value === 'all' ? t('adminMoney.refunds.all') : t(`status.refund.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <FilterBar
        hideSearch
        selects={[
          {
            param: 'category',
            label: t('adminMoney.refunds.allCategories'),
            options: REFUND_CATEGORIES.map((value) => ({ value, label: t(`adminMoney.refunds.categories.${value}`) })),
          },
        ]}
      />
      {outcome?.kind === 'result' && (
        <Alert variant={outcome.outcome === 'failed' ? 'destructive' : 'default'} role="status">
          {outcome.outcome === 'failed' ? <CircleAlert aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
          <AlertTitle>{t(`adminMoney.refunds.result.${outcome.outcome}.title`)}</AlertTitle>
          <AlertDescription>
            <p>
              {t(`adminMoney.refunds.result.${outcome.outcome}.text`)} <Money value={outcome.refund.amount} className="font-semibold" />
            </p>
            {outcome.refund.failure_reason && <p>{outcome.refund.failure_reason}</p>}
          </AlertDescription>
        </Alert>
      )}
      {outcome?.kind === 'error' && (
        <Alert variant="destructive" role="alert">
          <CircleAlert aria-hidden="true" />
          <AlertTitle>{t('adminMoney.refunds.processError')}</AlertTitle>
          <AlertDescription>
            <p>{outcome.message}</p>
            <p>{t('adminMoney.refunds.processErrorHelp')}</p>
          </AlertDescription>
        </Alert>
      )}
      {body}
      <Pagination pagination={list.data?.pagination} />
      {creating && <CreateRefundDialog open onOpenChange={(next) => !next && setCreating(false)} />}
      <ConfirmDialog
        open={Boolean(approving)}
        onOpenChange={(next) => !next && setApproving(null)}
        title={t('adminMoney.refunds.approveTitle')}
        description={
          approving && (
            <>
              {t('adminMoney.refunds.approveText')} <Money value={approving.amount} className="font-semibold" />
            </>
          )
        }
        confirmText={t('adminMoney.refunds.approve')}
        pending={approve.isPending}
        onConfirm={doApprove}
      />
      <ConfirmDialog
        open={Boolean(processing)}
        onOpenChange={(next) => !next && !process.isPending && setProcessing(null)}
        title={t('adminMoney.refunds.processTitle')}
        description={
          processing && (
            <>
              {t('adminMoney.refunds.processText')} <Money value={processing.amount} className="font-semibold" />
            </>
          )
        }
        confirmText={t('adminMoney.refunds.process')}
        destructive
        pending={process.isPending}
        onConfirm={doProcess}
      />
    </div>
  );
}
