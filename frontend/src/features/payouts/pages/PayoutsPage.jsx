import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DataTable from '@/components/common/DataTable';
import EmptyState from '@/components/common/EmptyState';
import Money from '@/components/common/Money';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import StatusBadge from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { useMyPayouts } from '@/features/payouts/api';
import { formatDate } from '@/lib/format';
import { useLang } from '@/hooks/useLang';

/** /farmer/payouts: every payout made to the farmer, newest first. */
export default function PayoutsPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const [params] = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const payouts = useMyPayouts(page);

  const columns = useMemo(
    () => [
      {
        id: 'order',
        header: t('payouts.history.order'),
        accessorFn: (row) => row.order_number,
        cell: ({ row }) => (
          <Link to={`/orders/${row.original.order_id}`} className="font-medium text-primary underline-offset-4 hover:underline">
            {row.original.order_number}
          </Link>
        ),
      },
      {
        id: 'amount',
        header: t('payouts.history.amount'),
        meta: { align: 'right' },
        cell: ({ row }) => <Money value={row.original.amount} />,
      },
      {
        id: 'status',
        header: t('payouts.history.status'),
        cell: ({ row }) => <StatusBadge kind="payout" value={row.original.status} />,
      },
      {
        id: 'reference',
        header: t('payouts.history.reference'),
        cell: ({ row }) => row.original.reference ?? '—',
      },
      {
        id: 'paid_on',
        header: t('payouts.history.paidOn'),
        cell: ({ row }) => (row.original.paid_on ? formatDate(row.original.paid_on, lang) : '—'),
      },
    ],
    [t, lang],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('payouts.history.title')}
        subtitle={t('payouts.history.subtitle')}
        actions={
          <Button asChild variant="outline" className="h-11">
            <Link to="/farmer/payout-method">{t('payouts.method.title')}</Link>
          </Button>
        }
      />
      <DataTable
        columns={columns}
        data={payouts.data?.items}
        getRowId={(row) => row.id}
        isLoading={payouts.isPending}
        error={payouts.error}
        onRetry={payouts.refetch}
        empty={<EmptyState icon={Wallet} title={t('payouts.history.empty')} description={t('payouts.history.emptyHelp')} />}
      />
      <Pagination pagination={payouts.data?.pagination} />
    </div>
  );
}
