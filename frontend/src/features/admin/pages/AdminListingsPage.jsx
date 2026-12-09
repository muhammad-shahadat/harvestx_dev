import { useNavigate, useSearchParams } from 'react-router';
import { Sprout } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DataTable from '@/components/common/DataTable';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import FilterBar from '@/components/common/FilterBar';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import StatusBadge from '@/components/common/StatusBadge';
import { useAdminListings } from '@/features/admin/api';
import { useLang } from '@/hooks/useLang';
import { pickName } from '@/lib/format';

const PAGE_SIZE = 20;
const STATUSES = ['draft', 'pending_approval', 'live', 'changes_requested', 'rejected', 'paused', 'archived', 'removed'];

/** /admin/listings: listings waiting for review first. Filters and page live in the URL. */
export default function AdminListingsPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const query = {
    status: params.get('status') || undefined,
    has_pending_revision: params.get('has_pending_revision') || undefined,
    page: Number(params.get('page')) || 1,
    limit: PAGE_SIZE,
  };
  const listings = useAdminListings(query);

  const columns = [
    {
      id: 'crop',
      header: t('admin.listings.crop'),
      cell: ({ row }) => {
        const item = row.original;
        return (
          <div className="min-w-0">
            <p className="break-words font-medium">{pickName({ name_bn: item.crop_name_bn, name_en: item.crop_name_en }, lang)}</p>
            {item.variety && <p className="break-words text-sm text-muted-foreground">{item.variety}</p>}
          </div>
        );
      },
    },
    { id: 'status', header: t('admin.listings.status'), cell: ({ row }) => <StatusBadge kind="listing" value={row.original.status} /> },
    {
      id: 'waiting',
      header: t('admin.listings.waiting'),
      cell: ({ row }) =>
        row.original.pending_revision_id ? (
          <DateTime value={row.original.submitted_at} />
        ) : (
          <span className="text-muted-foreground">{t('admin.listings.nothingWaiting')}</span>
        ),
    },
    { id: 'updated', header: t('admin.listings.updated'), cell: ({ row }) => <DateTime value={row.original.updated_at} /> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t('admin.listings.title')} subtitle={t('admin.listings.subtitle')} />
      <DataTable
        columns={columns}
        data={listings.data?.items}
        getRowId={(row) => row.id}
        isLoading={listings.isPending}
        error={listings.error}
        onRetry={listings.refetch}
        onRowClick={(row) => navigate(`/admin/listings/${row.id}`)}
        filters={
          <FilterBar
            hideSearch
            selects={[
              {
                param: 'status',
                label: t('admin.listings.allStatuses'),
                options: STATUSES.map((value) => ({ value, label: t(`status.listing.${value}`) })),
              },
              {
                param: 'has_pending_revision',
                label: t('admin.listings.anyReview'),
                options: [
                  { value: 'true', label: t('admin.listings.waitingOnly') },
                  { value: 'false', label: t('admin.listings.notWaiting') },
                ],
              },
            ]}
          />
        }
        empty={<EmptyState icon={Sprout} title={t('admin.listings.emptyTitle')} description={t('admin.listings.emptyText')} />}
      />
      <Pagination pagination={listings.data?.pagination} />
    </div>
  );
}
