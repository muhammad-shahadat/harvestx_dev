import { useNavigate, useSearchParams } from 'react-router';
import { FileCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DataTable from '@/components/common/DataTable';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import FilterBar from '@/components/common/FilterBar';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import StatusBadge from '@/components/common/StatusBadge';
import { useAdminApplications } from '@/features/admin/api';

const PAGE_SIZE = 20;
const STATUSES = ['pending', 'correction_requested', 'approved', 'rejected'];
const KINDS = ['farmer', 'buyer'];

/** /admin/applications: the review queue, oldest first. Filters and page live in the URL. */
export default function AdminApplicationsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const query = {
    status: params.get('status') || undefined,
    kind: params.get('kind') || undefined,
    page: Number(params.get('page')) || 1,
    limit: PAGE_SIZE,
  };
  const applications = useAdminApplications(query);

  const columns = [
    {
      id: 'applicant',
      header: t('admin.applications.applicant'),
      cell: ({ row }) => (
        <div className="min-w-0">
          <p className="break-words font-medium">{row.original.applicant_name}</p>
          <p className="break-all text-sm text-muted-foreground">{row.original.applicant_email}</p>
        </div>
      ),
    },
    { id: 'kind', header: t('admin.applications.kind'), cell: ({ row }) => t(`applications.kind.${row.original.kind}`) },
    {
      id: 'status',
      header: t('admin.applications.status'),
      cell: ({ row }) => <StatusBadge kind="application" value={row.original.status} />,
    },
    {
      id: 'submitted',
      header: t('applications.submittedAt'),
      cell: ({ row }) => <DateTime value={row.original.submitted_at} />,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t('admin.applications.title')} subtitle={t('admin.applications.subtitle')} />
      <DataTable
        columns={columns}
        data={applications.data?.items}
        getRowId={(row) => row.id}
        isLoading={applications.isPending}
        error={applications.error}
        onRetry={applications.refetch}
        onRowClick={(row) => navigate(`/admin/applications/${row.id}`)}
        filters={
          <FilterBar
            hideSearch
            selects={[
              {
                param: 'status',
                label: t('admin.applications.allStatuses'),
                options: STATUSES.map((value) => ({ value, label: t(`status.application.${value}`) })),
              },
              {
                param: 'kind',
                label: t('admin.applications.allKinds'),
                options: KINDS.map((value) => ({ value, label: t(`applications.kind.${value}`) })),
              },
            ]}
          />
        }
        empty={<EmptyState icon={FileCheck} title={t('admin.applications.emptyTitle')} description={t('admin.applications.emptyText')} />}
      />
      <Pagination pagination={applications.data?.pagination} />
    </div>
  );
}
