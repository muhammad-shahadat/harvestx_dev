import { useNavigate, useSearchParams } from 'react-router';
import { Plus, Truck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DataTable from '@/components/common/DataTable';
import EmptyState from '@/components/common/EmptyState';
import FilterBar from '@/components/common/FilterBar';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import StatusBadge from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { usePageParams } from '@/features/admin/usePage';
import { usePartners, useRuns } from '@/features/logistics/api';
import CreateRunDialog from '@/features/logistics/components/CreateRunDialog';
import { RUN_STATUSES, pick } from '@/features/logistics/logisticsRules';
import { useLang } from '@/hooks/useLang';
import { formatDate, pickName, toLocaleDigits } from '@/lib/format';

/**
 * /logistics/runs: pickup runs with filters (status, partner, date) and a "new run" button. `?create=1` opens the form
 * (an order card links here with `&order=<id>` to tick that order). A row opens the run.
 */
export default function LogisticsRunsPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = pick(params.get('status'), RUN_STATUSES);
  const partnerId = params.get('partner_id') ?? '';
  const runDate = /^20\d{2}-\d{2}-\d{2}$/.test(params.get('run_date') ?? '')
    ? params.get('run_date')
    : '';
  const creating = params.get('create') === '1';
  const partners = usePartners({ limit: 100 });
  const list = useRuns({
    ...(status ? { status } : {}),
    ...(partnerId ? { partner_id: partnerId } : {}),
    ...(runDate ? { run_date: runDate } : {}),
    ...usePageParams(),
  });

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
      id: 'date',
      header: t('logistics.runs.date'),
      cell: ({ row }) => (
        <span className="font-medium">{formatDate(row.original.run_date, lang)}</span>
      ),
    },
    {
      id: 'partner',
      header: t('logistics.runs.partner'),
      cell: ({ row }) => row.original.partner_name,
    },
    {
      id: 'district',
      header: t('logistics.runs.district'),
      cell: ({ row }) =>
        pickName(
          { name_bn: row.original.district_name_bn, name_en: row.original.district_name_en },
          lang,
        ),
    },
    {
      id: 'orders',
      header: t('logistics.runs.orders'),
      meta: { align: 'right' },
      cell: ({ row }) => toLocaleDigits(row.original.shipment_count, lang),
    },
    {
      id: 'status',
      header: t('logistics.runs.status'),
      cell: ({ row }) => <StatusBadge kind="run" value={row.original.status} />,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('logistics.runs.title')}
        subtitle={t('logistics.runs.subtitle')}
        actions={
          <Button className="h-11" onClick={() => setParam({ create: '1' })}>
            <Plus className="size-5" aria-hidden="true" />
            {t('logistics.runs.new')}
          </Button>
        }
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <FilterBar
            hideSearch
            selects={[
              {
                param: 'status',
                label: t('logistics.runs.status'),
                options: RUN_STATUSES.map((value) => ({ value, label: t(`status.run.${value}`) })),
              },
              {
                param: 'partner_id',
                label: t('logistics.runs.partner'),
                options: (partners.data?.items ?? []).map((partner) => ({
                  value: partner.id,
                  label: partner.name,
                })),
              },
            ]}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="run-date-filter" className="text-sm">
            {t('logistics.runs.date')}
          </Label>
          <Input
            id="run-date-filter"
            type="date"
            className="h-11 w-full sm:w-44"
            value={runDate}
            onChange={(e) => setParam({ run_date: e.target.value })}
          />
        </div>
      </div>
      <DataTable
        columns={columns}
        data={list.data?.items}
        getRowId={(row) => String(row.id)}
        isLoading={list.isPending}
        error={list.error}
        onRetry={list.refetch}
        onRowClick={(run) => navigate(`/logistics/runs/${run.id}`)}
        empty={
          <EmptyState
            icon={Truck}
            title={t('logistics.runs.emptyTitle')}
            description={t('logistics.runs.emptyText')}
          />
        }
      />
      <Pagination pagination={list.data?.pagination} />
      {creating && (
        <CreateRunDialog
          presetOrderId={params.get('order') ?? undefined}
          onClose={() => setParam({ create: '', order: '' })}
          onCreated={(run) => navigate(`/logistics/runs/${run.id}`)}
        />
      )}
    </div>
  );
}
