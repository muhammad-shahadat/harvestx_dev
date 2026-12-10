import { useNavigate, useSearchParams } from 'react-router';
import { Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DataTable from '@/components/common/DataTable';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import FilterBar from '@/components/common/FilterBar';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import StatusBadge from '@/components/common/StatusBadge';
import { useAdminUsers } from '@/features/admin/api';
import { ROLES } from '@/lib/constants';

const PAGE_SIZE = 20;
const STATUSES = ['pending_email_verification', 'active', 'suspended', 'banned', 'deactivated'];

/** /admin/users: every account, newest first. Filters (role, status, search `q`) and page live in the URL. */
export default function AdminUsersPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const users = useAdminUsers({
    role: params.get('role') || undefined,
    status: params.get('status') || undefined,
    q: params.get('q') || undefined,
    page: Number(params.get('page')) || 1,
    limit: PAGE_SIZE,
  });

  const columns = [
    { id: 'name', header: t('admin.users.name'), cell: ({ row }) => <span className="break-words font-medium">{row.original.full_name}</span> },
    { id: 'email', header: t('admin.users.email'), cell: ({ row }) => <span className="break-all">{row.original.email}</span> },
    { id: 'role', header: t('admin.users.role'), cell: ({ row }) => t(`account.roles.${row.original.role}`) },
    {
      id: 'status',
      header: t('admin.users.status'),
      cell: ({ row }) => <StatusBadge kind="account" value={row.original.account_status} />,
    },
    { id: 'joined', header: t('admin.users.joined'), cell: ({ row }) => <DateTime value={row.original.created_at} /> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t('admin.users.title')} subtitle={t('admin.users.subtitle')} />
      <DataTable
        columns={columns}
        data={users.data?.items}
        getRowId={(row) => row.id}
        isLoading={users.isPending}
        error={users.error}
        onRetry={users.refetch}
        onRowClick={(row) => navigate(`/admin/users/${row.id}`)}
        filters={
          <FilterBar
            searchParam="q"
            searchPlaceholder={t('admin.users.searchPlaceholder')}
            selects={[
              {
                param: 'role',
                label: t('admin.users.allRoles'),
                options: Object.values(ROLES).map((value) => ({ value, label: t(`account.roles.${value}`) })),
              },
              {
                param: 'status',
                label: t('admin.users.allStatuses'),
                options: STATUSES.map((value) => ({ value, label: t(`status.account.${value}`) })),
              },
            ]}
          />
        }
        empty={<EmptyState icon={Users} title={t('admin.users.emptyTitle')} description={t('admin.users.emptyText')} />}
      />
      <Pagination pagination={users.data?.pagination} />
    </div>
  );
}
