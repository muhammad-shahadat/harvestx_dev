import { useSearchParams } from 'react-router';
import { Flag } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import RelativeTime from '@/components/common/RelativeTime';
import { CardGridSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Card, CardContent } from '@/components/ui/card';
import { useMyReports } from '@/features/reports/api';

/** /account/reports: what I reported, the status, and the staff outcome once there is one. */
export default function MyReportsPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const query = useMyReports(page);

  let body;
  if (query.isPending) {
    body = <CardGridSkeleton count={3} />;
  } else if (query.isError) {
    body = <ErrorState error={query.error} onRetry={query.refetch} />;
  } else if (query.data.items.length === 0) {
    body = <EmptyState icon={Flag} title={t('reports.emptyTitle')} description={t('reports.emptyText')} />;
  } else {
    body = (
      <>
        <ul className="space-y-3">
          {query.data.items.map((report) => (
            <li key={report.id}>
              <Card>
                <CardContent className="space-y-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">
                      {t(`reports.target.${report.target_type}`, { defaultValue: report.target_type })}
                      {' · '}
                      {t(`reports.reasons.${report.reason}`, { defaultValue: report.reason })}
                    </p>
                    <StatusBadge kind="report" value={report.status} />
                  </div>
                  {report.note && <p className="text-sm whitespace-pre-wrap break-words">{report.note}</p>}
                  {report.outcome && (
                    <p className="rounded-md bg-muted p-3 text-sm whitespace-pre-wrap break-words">
                      <span className="font-medium">{t('reports.outcome')}: </span>
                      {report.outcome}
                    </p>
                  )}
                  <p className="text-sm text-muted-foreground">
                    {t('reports.sentAt')} <RelativeTime value={report.created_at} />
                  </p>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
        <Pagination pagination={query.data.pagination} />
      </>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title={t('account.links.reports')} subtitle={t('reports.mySubtitle')} backTo="/account" />
      {body}
    </div>
  );
}
