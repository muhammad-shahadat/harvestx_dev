import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import Money from '@/components/common/Money';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { TableSkeleton } from '@/components/common/Skeletons';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import MarkPaidDialog from '@/features/admin/components/payouts/MarkPaidDialog';
import PayoutCard from '@/features/admin/components/payouts/PayoutCard';
import RetryPayoutDialog from '@/features/admin/components/payouts/RetryPayoutDialog';
import {
  useAdminPayouts,
  useMarkPayoutFailed,
  useReversePayout,
  useStartPayout,
} from '@/features/admin/payoutApi';
import { PAYOUT_REASON_MAX, PAYOUT_STATUSES } from '@/features/admin/payoutSchemas';
import { useErrorMessage } from '@/features/admin/useErrorMessage';

const PAGE_SIZE = 20;

/**
 * /admin/payouts: every payout attempt, newest first, tabs by status. The buttons follow the status: pending (start, mark
 * failed), processing (mark paid, mark failed), paid (reverse), failed or reversed (retry). A new payout starts from a
 * settlement, so "Create payout" opens the settlements that are due. Nothing here changes on the screen before the server says so.
 */
export default function AdminPayoutsPage() {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const [params, setParams] = useSearchParams();
  const status = PAYOUT_STATUSES.includes(params.get('status')) ? params.get('status') : '';
  const list = useAdminPayouts({ status: status || undefined, page: Number(params.get('page')) || 1, limit: PAGE_SIZE });
  const start = useStartPayout();
  const fail = useMarkPayoutFailed();
  const reverse = useReversePayout();
  const [dialog, setDialog] = useState(null); // { action, payout }

  function onTab(next) {
    setParams(next === 'all' ? {} : { status: next }, { replace: true });
  }

  async function run(mutation, args, done) {
    try {
      await mutation.mutateAsync(args);
      toast.success(done);
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setDialog(null);
  }

  const close = (next) => !next && setDialog(null);
  const payout = dialog?.payout;

  let body;
  if (list.isPending) body = <TableSkeleton columns={4} />;
  else if (list.isError) body = <ErrorState error={list.error} onRetry={list.refetch} />;
  else if (list.data.items.length === 0) {
    body = <EmptyState icon={Wallet} title={t('adminPayouts.payouts.emptyTitle')} description={t('adminPayouts.payouts.emptyText')} />;
  } else {
    body = (
      <ul className="space-y-3">
        {list.data.items.map((item) => (
          <li key={item.id}>
            <PayoutCard payout={item} onAction={(action, row) => setDialog({ action, payout: row })} />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('adminPayouts.payouts.title')}
        subtitle={t('adminPayouts.payouts.subtitle')}
        actions={
          <Button asChild className="h-11">
            <Link to="/admin/settlements?status=due">{t('adminPayouts.payouts.create')}</Link>
          </Button>
        }
      />
      <Tabs value={status || 'all'} onValueChange={onTab}>
        <TabsList className="h-auto w-max">
          {['all', ...PAYOUT_STATUSES].map((value) => (
            <TabsTrigger key={value} value={value} className="min-h-11 px-3">
              {value === 'all' ? t('adminPayouts.payouts.all') : t(`status.payout.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {body}
      <Pagination pagination={list.data?.pagination} />

      <ConfirmDialog
        open={dialog?.action === 'start'}
        onOpenChange={close}
        title={t('adminPayouts.payouts.startTitle')}
        description={payout && <>{t('adminPayouts.payouts.startText')} <Money value={payout.amount} className="font-semibold" /></>}
        confirmText={t('adminPayouts.payouts.actions.start')}
        pending={start.isPending}
        onConfirm={() => run(start, payout.id, t('adminPayouts.payouts.started'))}
      />
      {dialog?.action === 'paid' && <MarkPaidDialog open onOpenChange={close} payout={payout} />}
      <ConfirmDialog
        open={dialog?.action === 'fail'}
        onOpenChange={close}
        title={t('adminPayouts.payouts.failTitle')}
        description={payout && <>{t('adminPayouts.payouts.failText')} <Money value={payout.amount} className="font-semibold" /></>}
        confirmText={t('adminPayouts.payouts.actions.fail')}
        destructive
        requireReason
        reasonMaxLength={PAYOUT_REASON_MAX}
        pending={fail.isPending}
        onConfirm={(reason) => run(fail, { id: payout.id, reason }, t('adminPayouts.payouts.failed'))}
      />
      <ConfirmDialog
        open={dialog?.action === 'reverse'}
        onOpenChange={close}
        title={t('adminPayouts.payouts.reverseTitle')}
        description={payout && <>{t('adminPayouts.payouts.reverseText')} <Money value={payout.amount} className="font-semibold" /></>}
        confirmText={t('adminPayouts.payouts.actions.reverse')}
        destructive
        requireReason
        reasonMaxLength={PAYOUT_REASON_MAX}
        pending={reverse.isPending}
        onConfirm={(reason) => run(reverse, { id: payout.id, reason }, t('adminPayouts.payouts.reversed'))}
      />
      {dialog?.action === 'retry' && <RetryPayoutDialog payout={payout} onClose={() => setDialog(null)} />}
    </div>
  );
}
