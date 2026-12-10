import { useState } from 'react';
import { UserCog, UserPlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import DataTable from '@/components/common/DataTable';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import StatusBadge from '@/components/common/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAdminStaff, useStaffStatus } from '@/features/admin/api';
import CreateStaffDialog from '@/features/admin/components/CreateStaffDialog';
import EditPermissionsDialog from '@/features/admin/components/EditPermissionsDialog';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useAccess } from '@/features/auth/useAccess';
import { useSearchParams } from 'react-router';

const PAGE_SIZE = 20;

/** /admin/staff: admin and logistics accounts, with their permissions. Create, edit permissions, deactivate, reactivate. */
export default function AdminStaffPage() {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const { user: me } = useAccess();
  const [params] = useSearchParams();
  const staff = useAdminStaff({ page: Number(params.get('page')) || 1, limit: PAGE_SIZE });
  const status = useStaffStatus();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [toggling, setToggling] = useState(null); // { member, action }

  function changeStatus(reason) {
    const { member, action } = toggling;
    status.mutate(
      { id: member.id, action, reason },
      {
        onSuccess: () => {
          setToggling(null);
          toast.success(t(`admin.staff.${action}.done`));
        },
        onError: (err) => {
          setToggling(null);
          toast.error(errorMessage(err));
        },
      },
    );
  }

  const columns = [
    {
      id: 'name',
      header: t('admin.staff.fullName'),
      cell: ({ row }) => (
        <div className="min-w-0">
          <p className="break-words font-medium">{row.original.full_name}</p>
          <p className="break-all text-sm text-muted-foreground">{row.original.email}</p>
        </div>
      ),
    },
    { id: 'role', header: t('admin.staff.role'), cell: ({ row }) => t(`account.roles.${row.original.role}`) },
    {
      id: 'permissions',
      header: t('admin.staff.permissions'),
      cell: ({ row }) =>
        row.original.permissions.length === 0 ? (
          <span className="text-sm text-muted-foreground">{t('admin.staff.noPermissions')}</span>
        ) : (
          <div className="flex flex-wrap gap-1">
            {row.original.permissions.map((p) => (
              <Badge key={p} variant="neutral">
                {t(`admin.permissions.${p}`)}
              </Badge>
            ))}
          </div>
        ),
    },
    { id: 'status', header: t('admin.users.status'), cell: ({ row }) => <StatusBadge kind="account" value={row.original.account_status} /> },
    {
      id: 'lastLogin',
      header: t('admin.users.lastLogin'),
      cell: ({ row }) => (row.original.last_login_at ? <DateTime value={row.original.last_login_at} /> : '—'),
    },
    {
      id: 'actions',
      header: t('admin.staff.actions'),
      cell: ({ row }) => {
        const member = row.original;
        const self = member.id === me?.id;
        const deactivated = member.account_status === 'deactivated';
        return (
          <div className="flex flex-wrap justify-end gap-2" onClick={(e) => e.stopPropagation()}>
            <Button variant="outline" className="h-11 md:h-10" onClick={() => setEditing(member)}>
              {t('admin.staff.editPermissions')}
            </Button>
            {deactivated ? (
              <Button variant="outline" className="h-11 md:h-10" onClick={() => setToggling({ member, action: 'reactivate' })}>
                {t('admin.staff.reactivate.button')}
              </Button>
            ) : (
              !self && (
                <Button variant="destructive" className="h-11 md:h-10" onClick={() => setToggling({ member, action: 'deactivate' })}>
                  {t('admin.staff.deactivate.button')}
                </Button>
              )
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('admin.staff.title')}
        subtitle={t('admin.staff.subtitle')}
        actions={
          <Button className="h-11" onClick={() => setCreating(true)}>
            <UserPlus className="size-5" aria-hidden="true" />
            {t('admin.staff.create')}
          </Button>
        }
      />
      <DataTable
        columns={columns}
        data={staff.data?.items}
        getRowId={(row) => row.id}
        isLoading={staff.isPending}
        error={staff.error}
        onRetry={staff.refetch}
        empty={<EmptyState icon={UserCog} title={t('admin.staff.emptyTitle')} description={t('admin.staff.emptyText')} />}
      />
      <Pagination pagination={staff.data?.pagination} />

      <CreateStaffDialog open={creating} onOpenChange={setCreating} />
      {editing && <EditPermissionsDialog staff={editing} onClose={() => setEditing(null)} />}
      {toggling && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setToggling(null)}
          title={t(`admin.staff.${toggling.action}.title`)}
          description={t(`admin.staff.${toggling.action}.text`, { name: toggling.member.full_name })}
          confirmText={t(`admin.staff.${toggling.action}.button`)}
          destructive={toggling.action === 'deactivate'}
          askReason
          pending={status.isPending}
          onConfirm={changeStatus}
        />
      )}
    </div>
  );
}
