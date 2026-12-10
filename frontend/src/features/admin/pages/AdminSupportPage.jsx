import { useNavigate, useSearchParams } from 'react-router';
import { LifeBuoy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DataTable from '@/components/common/DataTable';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import StatusBadge from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAdminSupportRequests } from '@/features/admin/payoutApi';
import { SUPPORT_STATUSES } from '@/features/support/api';
import { useAuthStore } from '@/stores/authStore';

const PAGE_SIZE = 20;

/** /admin/support: the support queue with tabs by status and a "mine" switch. A row opens the request. */
export default function AdminSupportPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const me = useAuthStore((state) => state.user?.id);
  const [params, setParams] = useSearchParams();
  const status = SUPPORT_STATUSES.includes(params.get('status')) ? params.get('status') : '';
  const mineOnly = params.get('assigned') === 'me' && Boolean(me);
  const list = useAdminSupportRequests({
    status: status || undefined,
    assigned_to: mineOnly ? me : undefined,
    page: Number(params.get('page')) || 1,
    limit: PAGE_SIZE,
  });

  function change(key, value) {
    const copy = new URLSearchParams(params);
    if (value) copy.set(key, value);
    else copy.delete(key);
    copy.delete('page');
    setParams(copy, { replace: true });
  }

  const columns = [
    { id: 'subject', header: t('adminPayouts.support.subject'), cell: ({ row }) => <span className="font-medium break-words">{row.original.subject}</span> },
    { id: 'from', header: t('adminPayouts.support.from'), cell: ({ row }) => <span className="break-words">{row.original.requester?.full_name}</span> },
    { id: 'status', header: t('adminPayouts.support.status'), cell: ({ row }) => <StatusBadge kind="support" value={row.original.status} /> },
    { id: 'assignee', header: t('adminPayouts.support.assignee'), cell: ({ row }) => row.original.assignee_name ?? t('adminPayouts.support.nobody') },
    { id: 'updated', header: t('adminPayouts.support.updatedAt'), cell: ({ row }) => <DateTime value={row.original.updated_at} /> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('adminPayouts.support.title')}
        subtitle={t('adminPayouts.support.subtitle')}
        actions={
          <Button variant={mineOnly ? 'default' : 'outline'} className="h-11" aria-pressed={mineOnly} onClick={() => change('assigned', mineOnly ? '' : 'me')}>
            {t('adminPayouts.support.mine')}
          </Button>
        }
      />
      <Tabs value={status || 'all'} onValueChange={(next) => change('status', next === 'all' ? '' : next)}>
        <TabsList className="h-auto w-max">
          {['all', ...SUPPORT_STATUSES].map((value) => (
            <TabsTrigger key={value} value={value} className="min-h-11 px-3">
              {value === 'all' ? t('adminPayouts.support.all') : t(`status.support.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <DataTable
        columns={columns}
        data={list.data?.items}
        getRowId={(row) => row.id}
        isLoading={list.isPending}
        error={list.error}
        onRetry={list.refetch}
        onRowClick={(row) => navigate(`/admin/support/${row.id}`)}
        empty={<EmptyState icon={LifeBuoy} title={t('adminPayouts.support.emptyTitle')} description={t('adminPayouts.support.emptyText')} />}
      />
      <Pagination pagination={list.data?.pagination} />
    </div>
  );
}
