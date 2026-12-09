import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { ScrollText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DataTable from '@/components/common/DataTable';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { useAuditEntries } from '@/features/admin/api';
import { auditQuery } from '@/features/admin/auditFilters';
import AuditEntrySheet from '@/features/admin/components/AuditEntrySheet';
import AuditFilters from '@/features/admin/components/AuditFilters';

const PAGE_SIZE = 20;

/** /admin/audit: the append-only log, newest first. A row opens a sheet with the values before and after. */
export default function AdminAuditPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const entries = useAuditEntries(auditQuery(params, PAGE_SIZE));
  const [selected, setSelected] = useState(null);

  const columns = [
    { id: 'time', header: t('admin.audit.time'), cell: ({ row }) => <DateTime value={row.original.created_at} /> },
    {
      id: 'actor',
      header: t('admin.audit.actor'),
      cell: ({ row }) => row.original.actor_name ?? t(`admin.audit.actorTypes.${row.original.actor_type}`, { defaultValue: row.original.actor_type }),
    },
    { id: 'action', header: t('admin.audit.action'), cell: ({ row }) => <span className="break-all font-medium">{row.original.action}</span> },
    {
      id: 'entity',
      header: t('admin.audit.entity'),
      cell: ({ row }) => (
        <div className="min-w-0">
          <p>{t(`admin.audit.entityTypes.${row.original.entity_type}`, { defaultValue: row.original.entity_type })}</p>
          <p className="break-all text-sm text-muted-foreground">{row.original.entity_id}</p>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t('admin.audit.title')} subtitle={t('admin.audit.subtitle')} />
      <DataTable
        columns={columns}
        data={entries.data?.items}
        getRowId={(row) => row.id}
        isLoading={entries.isPending}
        error={entries.error}
        onRetry={entries.refetch}
        onRowClick={setSelected}
        filters={<AuditFilters />}
        empty={<EmptyState icon={ScrollText} title={t('admin.audit.emptyTitle')} description={t('admin.audit.emptyText')} />}
      />
      <Pagination pagination={entries.data?.pagination} />
      <AuditEntrySheet entry={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
