import { Link } from 'react-router';
import { FileText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useOwnApplications } from '@/features/applications/api';
import { ROLES } from '@/lib/constants';
import { useAuthStore } from '@/stores/authStore';

function summary(application, t) {
  const d = application.details ?? {};
  if (application.kind === 'farmer') {
    return [d.full_name, d.farm_address, d.farmer_card_last4 && t('applications.cardEnding', { last4: d.farmer_card_last4 })];
  }
  return [d.business_name, d.business_type && t(`applications.businessType.${d.business_type}`, { defaultValue: d.business_type })];
}

/** /applications: history with status badge and reason; "Fix and resubmit" when a correction is asked. */
export default function ApplicationsPage() {
  const { t } = useTranslation();
  const role = useAuthStore((s) => s.user?.role);
  const applications = useOwnApplications();

  if (applications.isPending) return <PageSkeleton />;
  if (applications.isError) return <ErrorState error={applications.error} onRetry={applications.refetch} />;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title={t('applications.historyTitle')} backTo="/account" />
      {applications.data.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={t('applications.emptyTitle')}
          description={t('applications.emptyText')}
          action={
            role === ROLES.GENERAL_USER && (
              <Button asChild className="h-11">
                <Link to="/apply">{t('nav.apply')}</Link>
              </Button>
            )
          }
        />
      ) : (
        <ul className="space-y-3">
          {applications.data.map((application) => (
            <li key={application.id}>
              <Card>
                <CardContent className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold">{t(`applications.kind.${application.kind}`)}</h2>
                    <StatusBadge kind="application" value={application.status} />
                  </div>
                  {summary(application, t)
                    .filter(Boolean)
                    .map((line) => (
                      <p key={line} className="break-words text-sm">
                        {line}
                      </p>
                    ))}
                  {application.decision_reason && (
                    <p>
                      <span className="font-medium">{t('applications.reason')}: </span>
                      {application.decision_reason}
                    </p>
                  )}
                  <p className="text-sm text-muted-foreground">
                    {t('applications.submittedAt')}: <DateTime value={application.submitted_at} />
                    {application.decided_at && (
                      <>
                        {' · '}
                        {t('applications.decidedAt')}: <DateTime value={application.decided_at} />
                      </>
                    )}
                  </p>
                  {application.status === 'correction_requested' && role === ROLES.GENERAL_USER && (
                    <Button asChild className="h-11">
                      <Link to={`/apply/${application.kind}?resubmit=1`}>{t('applications.fixAndResubmit')}</Link>
                    </Button>
                  )}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
