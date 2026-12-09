import { useNavigate, useSearchParams } from 'react-router';
import { ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DataTable from '@/components/common/DataTable';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import StatusBadge from '@/components/common/StatusBadge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAdminComplaints } from '@/features/admin/moneyApi';
import { COMPLAINT_STATUSES } from '@/features/complaints/complaintRules';

const PAGE_SIZE = 20;

/** /admin/complaints: the queue, unresolved first and the longest waiting at the top. Tabs by status; page in the URL. */
export default function AdminComplaintsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = COMPLAINT_STATUSES.includes(params.get('status')) ? params.get('status') : '';
  const list = useAdminComplaints({
    status: status || undefined,
    page: Number(params.get('page')) || 1,
    limit: PAGE_SIZE,
  });

  function onTab(next) {
    setParams(next === 'all' ? {} : { status: next }, { replace: true });
  }

  const columns = [
    { id: 'order', header: t('adminMoney.complaints.order'), cell: ({ row }) => <span className="font-medium">{row.original.order_number}</span> },
    { id: 'type', header: t('adminMoney.complaints.type'), cell: ({ row }) => t(`complaints.types.${row.original.type}`, { defaultValue: row.original.type }) },
    { id: 'buyer', header: t('adminMoney.orders.buyer'), cell: ({ row }) => <span className="break-words">{row.original.buyer_name}</span> },
    { id: 'farmer', header: t('adminMoney.orders.farmer'), cell: ({ row }) => <span className="break-words">{row.original.farmer_name}</span> },
    { id: 'status', header: t('adminMoney.complaints.status'), cell: ({ row }) => <StatusBadge kind="complaint" value={row.original.status} /> },
    { id: 'raised', header: t('adminMoney.complaints.raised'), cell: ({ row }) => <DateTime value={row.original.created_at} /> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t('adminMoney.complaints.title')} subtitle={t('adminMoney.complaints.subtitle')} />
      <Tabs value={status || 'all'} onValueChange={onTab}>
        <TabsList className="h-auto w-max">
          {['all', ...COMPLAINT_STATUSES].map((value) => (
            <TabsTrigger key={value} value={value} className="min-h-11 px-3">
              {t(`complaints.tabs.${value}`)}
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
        onRowClick={(row) => navigate(`/admin/complaints/${row.id}`)}
        empty={<EmptyState icon={ShieldAlert} title={t('adminMoney.complaints.emptyTitle')} description={t('adminMoney.complaints.emptyText')} />}
      />
      <Pagination pagination={list.data?.pagination} />
    </div>
  );
}
