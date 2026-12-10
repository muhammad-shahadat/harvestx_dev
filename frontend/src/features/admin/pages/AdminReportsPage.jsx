import { useNavigate, useSearchParams } from 'react-router';
import { Flag } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DataTable from '@/components/common/DataTable';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import FilterBar from '@/components/common/FilterBar';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import StatusBadge from '@/components/common/StatusBadge';
import { useAdminReports } from '@/features/admin/api';

const PAGE_SIZE = 20;
const STATUSES = ['open', 'under_review', 'action_taken', 'dismissed'];
const TARGET_TYPES = ['listing', 'message', 'user', 'demand_request', 'demand_offer'];

/** /admin/reports: the report queue, oldest first. Filters and page live in the URL. */
export default function AdminReportsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const reports = useAdminReports({
    status: params.get('status') || undefined,
    target_type: params.get('target_type') || undefined,
    page: Number(params.get('page')) || 1,
    limit: PAGE_SIZE,
  });

  const columns = [
    { id: 'target', header: t('admin.reports.target'), cell: ({ row }) => t(`reports.target.${row.original.target_type}`) },
    { id: 'reason', header: t('admin.reports.reason'), cell: ({ row }) => t(`reports.reasons.${row.original.reason}`, { defaultValue: row.original.reason }) },
    { id: 'reporter', header: t('admin.reports.reporter'), cell: ({ row }) => <span className="break-words">{row.original.reporter_name}</span> },
    { id: 'status', header: t('admin.reports.status'), cell: ({ row }) => <StatusBadge kind="report" value={row.original.status} /> },
    { id: 'created', header: t('admin.reports.sent'), cell: ({ row }) => <DateTime value={row.original.created_at} /> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t('admin.reports.title')} subtitle={t('admin.reports.subtitle')} />
      <DataTable
        columns={columns}
        data={reports.data?.items}
        getRowId={(row) => row.id}
        isLoading={reports.isPending}
        error={reports.error}
        onRetry={reports.refetch}
        onRowClick={(row) => navigate(`/admin/reports/${row.id}`)}
        filters={
          <FilterBar
            hideSearch
            selects={[
              {
                param: 'status',
                label: t('admin.reports.allStatuses'),
                options: STATUSES.map((value) => ({ value, label: t(`status.report.${value}`) })),
              },
              {
                param: 'target_type',
                label: t('admin.reports.allTypes'),
                options: TARGET_TYPES.map((value) => ({ value, label: t(`reports.target.${value}`) })),
              },
            ]}
          />
        }
        empty={<EmptyState icon={Flag} title={t('admin.reports.emptyTitle')} description={t('admin.reports.emptyText')} />}
      />
      <Pagination pagination={reports.data?.pagination} />
    </div>
  );
}
