import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { RotateCcw, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import DataTable from '@/components/common/DataTable';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import FilterBar from '@/components/common/FilterBar';
import Money from '@/components/common/Money';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import Quantity from '@/components/common/Quantity';
import ReasonDialog from '@/components/common/ReasonDialog';
import StatusBadge from '@/components/common/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import CreateRefundDialog from '@/features/admin/components/money/CreateRefundDialog';
import { useLatePayments, useReinstatePayment } from '@/features/admin/moneyApi';
import { LATE_RESOLUTIONS } from '@/features/admin/moneySchemas';
import { useErrorMessage } from '@/features/admin/useErrorMessage';

const PAGE_SIZE = 20;
const RESOLUTION_VARIANT = { refund_required: 'warning', reinstated: 'success', refunded: 'neutral' };

/**
 * /admin/late-payments: payments that came after the time to pay ended. For each, the order and how much stock the
 * listing has now, and the two ways out: reinstate the order (stock is reserved again; the server refuses clearly when the
 * stock is short) or refund the payment.
 */
export default function AdminLatePaymentsPage() {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const [params] = useSearchParams();
  const list = useLatePayments({
    late_resolution: params.get('late_resolution') || undefined,
    page: Number(params.get('page')) || 1,
    limit: PAGE_SIZE,
  });
  const reinstate = useReinstatePayment();
  const [reinstating, setReinstating] = useState(null);
  const [refunding, setRefunding] = useState(null);

  async function doReinstate(reason) {
    try {
      await reinstate.mutateAsync({ id: reinstating.id, reason });
      setReinstating(null);
      toast.success(t('adminMoney.late.reinstated'));
    } catch (err) {
      // 409 STOCK_UNAVAILABLE and the like: the server's own words, in the dialog's place, then the list is read again.
      setReinstating(null);
      toast.error(errorMessage(err), { duration: 10000 });
    }
  }

  const columns = [
    {
      id: 'order',
      header: t('adminMoney.late.order'),
      cell: ({ row }) => (
        <Link to={`/admin/orders/${row.original.order_id}`} className="font-medium text-primary underline-offset-4 hover:underline" onClick={(e) => e.stopPropagation()}>
          {row.original.order_number}
        </Link>
      ),
    },
    {
      id: 'amount',
      header: t('adminMoney.late.amount'),
      meta: { align: 'right' },
      cell: ({ row }) => <Money value={row.original.amount} />,
    },
    {
      id: 'state',
      header: t('adminMoney.late.state'),
      cell: ({ row }) => (
        <span className="inline-flex flex-wrap justify-end gap-1">
          <StatusBadge kind="order" value={row.original.order_status} />
          {row.original.late_resolution && (
            <Badge variant={RESOLUTION_VARIANT[row.original.late_resolution]}>{t(`adminMoney.late.resolution.${row.original.late_resolution}`)}</Badge>
          )}
        </span>
      ),
    },
    {
      id: 'stock',
      header: t('adminMoney.late.stock'),
      cell: ({ row }) =>
        row.original.listing_available_quantity === null || row.original.listing_available_quantity === undefined ? (
          '—'
        ) : (
          <span className="text-sm">
            {t('adminMoney.late.needs')} <Quantity value={row.original.quantity} unit={row.original.unit_code} />
            {' · '}
            {t('adminMoney.late.has')} <Quantity value={row.original.listing_available_quantity} unit={row.original.unit_code} />
          </span>
        ),
    },
    {
      id: 'arrived',
      header: t('adminMoney.late.arrived'),
      cell: ({ row }) => (row.original.verified_at ? <DateTime value={row.original.verified_at} /> : '—'),
    },
    {
      id: 'actions',
      header: t('adminMoney.late.actions'),
      cell: ({ row }) =>
        row.original.late_resolution === 'refund_required' ? (
          <span className="inline-flex flex-wrap justify-end gap-2" onClick={(e) => e.stopPropagation()}>
            <Button size="sm" className="h-11 md:h-10" onClick={() => setReinstating(row.original)}>
              <Undo2 className="size-4" aria-hidden="true" />
              {t('adminMoney.late.reinstate')}
            </Button>
            <Button size="sm" variant="outline" className="h-11 md:h-10" onClick={() => setRefunding(row.original)}>
              <RotateCcw className="size-4" aria-hidden="true" />
              {t('adminMoney.late.refund')}
            </Button>
          </span>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t('adminMoney.late.title')} subtitle={t('adminMoney.late.subtitle')} />
      <DataTable
        columns={columns}
        data={list.data?.items}
        getRowId={(row) => row.id}
        isLoading={list.isPending}
        error={list.error}
        onRetry={list.refetch}
        filters={
          <FilterBar
            hideSearch
            selects={[
              {
                param: 'late_resolution',
                label: t('adminMoney.late.allResolutions'),
                options: LATE_RESOLUTIONS.map((value) => ({ value, label: t(`adminMoney.late.resolution.${value}`) })),
              },
            ]}
          />
        }
        empty={<EmptyState title={t('adminMoney.late.emptyTitle')} description={t('adminMoney.late.emptyText')} />}
      />
      <Pagination pagination={list.data?.pagination} />
      <ReasonDialog
        open={Boolean(reinstating)}
        onOpenChange={(next) => !next && setReinstating(null)}
        title={t('adminMoney.late.reinstateTitle', { number: reinstating?.order_number })}
        description={
          reinstating && (
            <>
              {t('adminMoney.late.reinstateText')} <Money value={reinstating.amount} className="font-semibold" />
            </>
          )
        }
        confirmText={t('adminMoney.late.reinstate')}
        pending={reinstate.isPending}
        onConfirm={doReinstate}
      />
      {refunding && <CreateRefundDialog open onOpenChange={(next) => !next && setRefunding(null)} paymentId={refunding.id} category="late_payment" />}
    </div>
  );
}
