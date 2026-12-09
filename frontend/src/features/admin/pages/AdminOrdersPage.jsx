import { useNavigate, useSearchParams } from 'react-router';
import { Package, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DataTable from '@/components/common/DataTable';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import FilterBar from '@/components/common/FilterBar';
import Money from '@/components/common/Money';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import StatusBadge from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { useAdminOrders } from '@/features/admin/moneyApi';

const PAGE_SIZE = 20;
const ORDER_STATUSES = [
  'requested',
  'changes_proposed',
  'awaiting_aggregation',
  'awaiting_payment',
  'confirmed',
  'completed',
  'cancellation_requested',
  'cancelled',
  'rejected',
  'expired',
];
const PAYMENT_STATUSES = ['unpaid', 'pending', 'paid', 'partially_refunded', 'refunded'];

/**
 * /admin/orders: every order, newest first. The server takes `order_status` (the plan said `status`; the validator says
 * `order_status`), `payment_status`, `user_id` (buyer or farmer) and an exact `order_number`. All of them and the page live in
 * the URL; the search box sends the order number exactly as typed (trimmed).
 */
export default function AdminOrdersPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const userId = params.get('user_id') || undefined;
  const orders = useAdminOrders({
    order_status: params.get('order_status') || undefined,
    payment_status: params.get('payment_status') || undefined,
    user_id: userId,
    order_number: params.get('order_number') || undefined,
    page: Number(params.get('page')) || 1,
    limit: PAGE_SIZE,
  });

  function clearUser() {
    const copy = new URLSearchParams(params);
    copy.delete('user_id');
    copy.delete('page');
    setParams(copy, { replace: true });
  }

  const columns = [
    {
      id: 'number',
      header: t('adminMoney.orders.number'),
      cell: ({ row }) => <span className="font-medium">{row.original.order_number}</span>,
    },
    {
      id: 'buyer',
      header: t('adminMoney.orders.buyer'),
      cell: ({ row }) => (
        <span className="break-words">
          {row.original.buyer_business_name || row.original.buyer_name}
          {['suspended', 'banned'].includes(row.original.buyer_account_status) && (
            <StatusBadge kind="account" value={row.original.buyer_account_status} className="ms-2" />
          )}
        </span>
      ),
    },
    {
      id: 'farmer',
      header: t('adminMoney.orders.farmer'),
      cell: ({ row }) => (
        <span className="break-words">
          {row.original.farmer_name}
          {['suspended', 'banned'].includes(row.original.farmer_account_status) && (
            <StatusBadge kind="account" value={row.original.farmer_account_status} className="ms-2" />
          )}
        </span>
      ),
    },
    {
      id: 'status',
      header: t('adminMoney.orders.status'),
      cell: ({ row }) => (
        <span className="inline-flex flex-wrap justify-end gap-1">
          <StatusBadge kind="order" value={row.original.order_status} />
          <StatusBadge kind="payment" value={row.original.payment_status} />
        </span>
      ),
    },
    {
      id: 'subtotal',
      header: t('adminMoney.orders.subtotal'),
      meta: { align: 'right' },
      cell: ({ row }) => <Money value={row.original.subtotal} />,
    },
    {
      id: 'total',
      header: t('adminMoney.orders.total'),
      meta: { align: 'right' },
      cell: ({ row }) => (row.original.total_payable ? <Money value={row.original.total_payable} /> : '—'),
    },
    {
      id: 'created',
      header: t('adminMoney.orders.placed'),
      cell: ({ row }) => <DateTime value={row.original.created_at} />,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t('adminMoney.orders.title')} subtitle={t('adminMoney.orders.subtitle')} />
      <DataTable
        columns={columns}
        data={orders.data?.items}
        getRowId={(row) => row.id}
        isLoading={orders.isPending}
        error={orders.error}
        onRetry={orders.refetch}
        onRowClick={(row) => navigate(`/admin/orders/${row.id}`)}
        filters={
          <div className="space-y-3">
            <FilterBar
              searchParam="order_number"
              searchPlaceholder={t('adminMoney.orders.searchNumber')}
              selects={[
                {
                  param: 'order_status',
                  label: t('adminMoney.orders.allStatuses'),
                  options: ORDER_STATUSES.map((value) => ({ value, label: t(`status.order.${value}`) })),
                },
                {
                  param: 'payment_status',
                  label: t('adminMoney.orders.allPayments'),
                  options: PAYMENT_STATUSES.map((value) => ({ value, label: t(`status.payment.${value}`) })),
                },
              ]}
            />
            {userId && (
              <Button type="button" variant="outline" className="h-11" onClick={clearUser}>
                <X className="size-5" aria-hidden="true" />
                {t('adminMoney.orders.userFilter')}
              </Button>
            )}
          </div>
        }
        empty={<EmptyState icon={Package} title={t('adminMoney.orders.emptyTitle')} description={t('adminMoney.orders.emptyText')} />}
      />
      <Pagination pagination={orders.data?.pagination} />
    </div>
  );
}
