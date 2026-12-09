import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Warehouse } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import DataTable from '@/components/common/DataTable';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { usePageParams } from '@/features/admin/usePage';
import { useClosePool, usePools } from '@/features/logistics/api';
import {
  POOL_STATUSES,
  canClosePool,
  isReducedPool,
  pick,
} from '@/features/logistics/logisticsRules';
import { useLang } from '@/hooks/useLang';
import { pickName, toLocaleDigits } from '@/lib/format';

const POOL_TABS = ['reached', 'collecting', 'closed'];

/**
 * /logistics/pools: the district totals of each crop. Reached pools come first (the threshold is met and the crop can be
 * collected); a pool is "reduced" when orders left it after that. Closing a pool says its run has been dispatched.
 */
export default function LogisticsPoolsPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const errorMessage = useErrorMessage();
  const [params, setParams] = useSearchParams();
  const tab =
    params.get('status') === 'all' ? 'all' : pick(params.get('status'), POOL_STATUSES, 'reached');
  const list = usePools({ ...(tab === 'all' ? {} : { status: tab }), ...usePageParams() });
  const close = useClosePool();
  const [closing, setClosing] = useState(null);
  const n = (value) => toLocaleDigits(value ?? 0, lang);
  const kg = (value) => `${toLocaleDigits(value ?? 0, lang)} ${t('browse.kg')}`;

  function onTab(next) {
    const copy = new URLSearchParams(params);
    copy.set('status', next);
    copy.delete('page');
    setParams(copy, { replace: true });
  }

  function doClose(reason) {
    close.mutate(
      { id: closing.id, reason },
      {
        onSuccess: () => {
          setClosing(null);
          toast.success(t('logistics.pools.closed'));
        },
        onError: (err) => {
          setClosing(null);
          toast.error(errorMessage(err));
        },
      },
    );
  }

  const columns = [
    {
      id: 'pool',
      header: t('logistics.pools.pool'),
      cell: ({ row }) => (
        <div className="min-w-0">
          <p className="font-medium">
            {pickName(
              { name_bn: row.original.crop_name_bn, name_en: row.original.crop_name_en },
              lang,
            )}
          </p>
          <p className="text-sm text-muted-foreground">
            {pickName(
              { name_bn: row.original.district_name_bn, name_en: row.original.district_name_en },
              lang,
            )}
          </p>
        </div>
      ),
    },
    {
      id: 'status',
      header: t('logistics.pools.status'),
      cell: ({ row }) => (
        <div className="flex flex-wrap justify-end gap-2 md:justify-start">
          <Badge
            variant={
              row.original.status === 'reached'
                ? 'success'
                : row.original.status === 'closed'
                  ? 'neutral'
                  : 'progress'
            }
          >
            {t(`status.pool.${row.original.status}`)}
          </Badge>
          {isReducedPool(row.original) && (
            <Badge variant="warning">{t('logistics.pools.reduced')}</Badge>
          )}
        </div>
      ),
    },
    {
      id: 'total',
      header: t('logistics.pools.total'),
      meta: { align: 'right' },
      cell: ({ row }) =>
        row.original.threshold_kg
          ? t('logistics.pools.ofThreshold', {
              total: kg(row.original.total_kg),
              threshold: kg(row.original.threshold_kg),
            })
          : kg(row.original.total_kg),
    },
    {
      id: 'orders',
      header: t('logistics.pools.orders'),
      meta: { align: 'right' },
      cell: ({ row }) =>
        t('logistics.pools.orderCounts', {
          waiting: n(row.original.waiting_order_count),
          confirmed: n(row.original.confirmed_order_count),
        }),
    },
    {
      id: 'released',
      header: t('logistics.pools.released'),
      meta: { align: 'right' },
      cell: ({ row }) => (isReducedPool(row.original) ? kg(row.original.released_kg) : '—'),
    },
    {
      id: 'deadline',
      header: t('logistics.pools.deadline'),
      cell: ({ row }) =>
        row.original.reached_at ? (
          <DateTime value={row.original.reached_at} />
        ) : (
          <DateTime value={row.original.deadline_at} />
        ),
    },
    {
      id: 'actions',
      header: t('catalogue.actions'),
      meta: { align: 'right' },
      cell: ({ row }) =>
        canClosePool(row.original) && (
          <Button
            variant="outline"
            className="h-11 md:h-10"
            onClick={() => setClosing(row.original)}
          >
            {t('logistics.pools.close')}
          </Button>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t('logistics.pools.title')} subtitle={t('logistics.pools.subtitle')} />
      <Tabs value={tab} onValueChange={onTab}>
        <TabsList className="h-auto w-max">
          {[...POOL_TABS, 'all'].map((value) => (
            <TabsTrigger key={value} value={value} className="min-h-11 px-3">
              {value === 'all' ? t('logistics.pools.all') : t(`status.pool.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <DataTable
        columns={columns}
        data={list.data?.items}
        getRowId={(row) => String(row.id)}
        isLoading={list.isPending}
        error={list.error}
        onRetry={list.refetch}
        empty={
          <EmptyState
            icon={Warehouse}
            title={t('logistics.pools.emptyTitle')}
            description={t('logistics.pools.emptyText')}
          />
        }
      />
      <Pagination pagination={list.data?.pagination} />
      {closing && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setClosing(null)}
          title={t('logistics.pools.closeTitle')}
          description={t('logistics.pools.closeText')}
          confirmText={t('logistics.pools.close')}
          askReason
          pending={close.isPending}
          onConfirm={doClose}
        />
      )}
    </div>
  );
}
