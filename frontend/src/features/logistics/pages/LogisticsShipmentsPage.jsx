import { Link, useNavigate, useSearchParams } from 'react-router';
import { Package, TriangleAlert, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DataTable from '@/components/common/DataTable';
import EmptyState from '@/components/common/EmptyState';
import FilterBar from '@/components/common/FilterBar';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import RelativeTime from '@/components/common/RelativeTime';
import StatusBadge from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { usePageParams } from '@/features/admin/usePage';
import { useShipments } from '@/features/logistics/api';
import { CropQuantity } from '@/features/logistics/components/LogisticsParts';
import { ORDER_STATUSES, SHIPMENT_STATUSES, pick } from '@/features/logistics/logisticsRules';
import { useLang } from '@/hooks/useLang';
import { formatDate, toLocaleDigits } from '@/lib/format';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * /logistics/shipments: every shipment, newest change first. Filters: status, order status, the run (`run_id`, set by a link
 * from a run) and a button that shows only the shipments in exception. A row opens the shipment.
 */
export default function LogisticsShipmentsPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = pick(params.get('status'), SHIPMENT_STATUSES);
  const orderStatus = pick(params.get('order_status'), ORDER_STATUSES);
  const runId = UUID.test(params.get('run_id') ?? '') ? params.get('run_id') : '';
  const list = useShipments({
    ...(status ? { status } : {}),
    ...(orderStatus ? { order_status: orderStatus } : {}),
    ...(runId ? { run_id: runId } : {}),
    ...usePageParams(),
  });
  const onlyExceptions = status === 'delivery_exception';

  function setParam(changes) {
    const copy = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) copy.set(key, value);
      else copy.delete(key);
    }
    copy.delete('page');
    setParams(copy, { replace: true });
  }

  const columns = [
    {
      id: 'order',
      header: t('logistics.shipments.order'),
      cell: ({ row }) => <span className="font-medium">{row.original.order_number}</span>,
    },
    {
      id: 'crop',
      header: t('logistics.shipments.crop'),
      cell: ({ row }) => <CropQuantity row={row.original} />,
    },
    {
      id: 'partner',
      header: t('logistics.shipments.partner'),
      cell: ({ row }) => row.original.partner_name ?? '—',
    },
    {
      id: 'run',
      header: t('logistics.shipments.runDate'),
      cell: ({ row }) => (row.original.run_date ? formatDate(row.original.run_date, lang) : '—'),
    },
    {
      id: 'status',
      header: t('logistics.shipments.status'),
      cell: ({ row }) => <StatusBadge kind="shipment" value={row.original.status} />,
    },
    {
      id: 'attempts',
      header: t('logistics.shipments.attempts'),
      meta: { align: 'right' },
      cell: ({ row }) => toLocaleDigits(row.original.failed_attempts, lang),
    },
    {
      id: 'updated',
      header: t('logistics.shipments.updated'),
      cell: ({ row }) => <RelativeTime value={row.original.updated_at} />,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('logistics.shipments.title')}
        subtitle={t('logistics.shipments.subtitle')}
        actions={
          <Button
            variant={onlyExceptions ? 'default' : 'outline'}
            className="h-11"
            aria-pressed={onlyExceptions}
            onClick={() => setParam({ status: onlyExceptions ? '' : 'delivery_exception' })}
          >
            <TriangleAlert className="size-5" aria-hidden="true" />
            {t('logistics.shipments.exceptions')}
          </Button>
        }
      />
      <FilterBar
        hideSearch
        selects={[
          {
            param: 'status',
            label: t('logistics.shipments.status'),
            options: SHIPMENT_STATUSES.map((value) => ({
              value,
              label: t(`status.shipment.${value}`),
            })),
          },
          {
            param: 'order_status',
            label: t('logistics.shipments.orderStatus'),
            options: ORDER_STATUSES.map((value) => ({ value, label: t(`status.order.${value}`) })),
          },
        ]}
      />
      {runId && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>{t('logistics.shipments.onlyRun')}</span>
          <Button asChild variant="link" className="h-11">
            <Link to={`/logistics/runs/${runId}`}>{t('logistics.shipments.openRun')}</Link>
          </Button>
          <Button variant="outline" className="h-11" onClick={() => setParam({ run_id: '' })}>
            <X className="size-4" aria-hidden="true" />
            {t('logistics.shipments.clearRun')}
          </Button>
        </div>
      )}
      <DataTable
        columns={columns}
        data={list.data?.items}
        getRowId={(row) => String(row.id)}
        isLoading={list.isPending}
        error={list.error}
        onRetry={list.refetch}
        onRowClick={(shipment) => navigate(`/logistics/shipments/${shipment.id}`)}
        empty={
          <EmptyState
            icon={Package}
            title={t('logistics.shipments.emptyTitle')}
            description={t('logistics.shipments.emptyText')}
          />
        }
      />
      <Pagination pagination={list.data?.pagination} />
    </div>
  );
}
