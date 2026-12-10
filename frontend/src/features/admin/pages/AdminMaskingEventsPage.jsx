import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { MessageSquareWarning } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DataTable from '@/components/common/DataTable';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import StatusBadge from '@/components/common/StatusBadge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useMaskingEvents } from '@/features/admin/api';
import { dhakaDayStartIso } from '@/features/admin/moderation';
import { useAccess } from '@/features/auth/useAccess';
import { useLang } from '@/hooks/useLang';
import { toLocaleDigits } from '@/lib/format';

const PAGE_SIZE = 20;

/** /admin/masking-events: how often each user's text had a phone number, email or link hidden. Most masked first. */
export default function AdminMaskingEventsPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const { can } = useAccess();
  const [params, setParams] = useSearchParams();
  const sinceDay = params.get('since') ?? '';
  const [typed, setTyped] = useState(sinceDay);
  const events = useMaskingEvents({
    since: dhakaDayStartIso(sinceDay) || undefined,
    page: Number(params.get('page')) || 1,
    limit: PAGE_SIZE,
  });

  function changeSince(value) {
    setTyped(value);
    const copy = new URLSearchParams(params);
    copy.delete('page');
    if (value) copy.set('since', value);
    else copy.delete('since');
    setParams(copy, { replace: true });
  }

  const columns = [
    {
      id: 'user',
      header: t('admin.masking.user'),
      cell: ({ row }) =>
        can('user_management') ? (
          <Link to={`/admin/users/${row.original.user_id}`} className="break-words font-medium text-primary underline-offset-4 hover:underline">
            {row.original.full_name}
          </Link>
        ) : (
          <span className="break-words font-medium">{row.original.full_name}</span>
        ),
    },
    { id: 'role', header: t('admin.users.role'), cell: ({ row }) => t(`account.roles.${row.original.role}`, { defaultValue: row.original.role }) },
    { id: 'account', header: t('admin.users.status'), cell: ({ row }) => <StatusBadge kind="account" value={row.original.account_status} /> },
    {
      id: 'count',
      header: t('admin.masking.count'),
      meta: { align: 'right' },
      cell: ({ row }) => <span className="font-semibold">{toLocaleDigits(row.original.event_count, lang)}</span>,
    },
    {
      id: 'kinds',
      header: t('admin.masking.kinds'),
      cell: ({ row }) => row.original.kinds.map((kind) => t(`admin.masking.kind.${kind}`, { defaultValue: kind })).join(', '),
    },
    {
      id: 'contexts',
      header: t('admin.masking.contexts'),
      cell: ({ row }) => row.original.contexts.map((c) => t(`admin.masking.context.${c}`, { defaultValue: c })).join(', '),
    },
    { id: 'last', header: t('admin.masking.last'), cell: ({ row }) => <DateTime value={row.original.last_event_at} /> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t('admin.masking.title')} subtitle={t('admin.masking.subtitle')} />
      <DataTable
        columns={columns}
        data={events.data?.items}
        getRowId={(row) => row.user_id}
        isLoading={events.isPending}
        error={events.error}
        onRetry={events.refetch}
        filters={
          <div className="flex max-w-xs flex-col gap-2">
            <Label htmlFor="masking-since">{t('admin.masking.since')}</Label>
            <Input id="masking-since" type="date" className="h-11" value={typed} onChange={(e) => changeSince(e.target.value)} />
          </div>
        }
        empty={<EmptyState icon={MessageSquareWarning} title={t('admin.masking.emptyTitle')} description={t('admin.masking.emptyText')} />}
      />
      <Pagination pagination={events.data?.pagination} />
    </div>
  );
}
