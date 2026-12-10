import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import { Button } from '@/components/ui/button';
import ApplicationStatusCard from '@/features/applications/components/ApplicationStatusCard';
import { pickCurrentApplication } from '@/features/applications/currentApplication';
import { useGeneralDashboard } from '@/features/dashboards/api';

/** /home (general user): welcome, application status, "Browse crops" and "Apply". */
export default function GeneralHomePage() {
  const { t } = useTranslation();
  const dashboard = useGeneralDashboard();

  if (dashboard.isPending) return <PageSkeleton />;
  if (dashboard.isError) return <ErrorState error={dashboard.error} onRetry={dashboard.refetch} />;

  const current = pickCurrentApplication(dashboard.data.applications);
  const pending = current?.status === 'pending';
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title={t('home.welcome', { name: dashboard.data.profile.full_name })}
        subtitle={t('home.role.general_user')}
      />
      <ApplicationStatusCard application={current} />
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button asChild className="h-11">
          <Link to="/browse">{t('home.browseCrops')}</Link>
        </Button>
        {!pending && (
          <Button asChild variant="outline" className="h-11">
            <Link to="/apply">{t('nav.apply')}</Link>
          </Button>
        )}
      </div>
    </div>
  );
}
