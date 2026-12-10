import { Link } from 'react-router';
import { Sprout, Store } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import ApplicationStatusCard from '@/features/applications/components/ApplicationStatusCard';
import { pickCurrentApplication } from '@/features/applications/currentApplication';
import { useOwnApplications } from '@/features/applications/api';

const CHOICES = [
  { kind: 'farmer', icon: Sprout },
  { kind: 'buyer', icon: Store },
];

/** /apply: choose farmer or buyer; shows the latest application. */
export default function ApplyPage() {
  const { t } = useTranslation();
  const applications = useOwnApplications();

  if (applications.isPending) return <PageSkeleton />;
  if (applications.isError) return <ErrorState error={applications.error} onRetry={applications.refetch} />;

  const pending = applications.data.some((a) => a.status === 'pending');
  const current = pickCurrentApplication(applications.data);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title={t('applications.applyTitle')} subtitle={t('applications.applyIntro')} />
      {current && <ApplicationStatusCard application={current} />}
      {pending && (
        <Alert>
          <AlertDescription>{t('applications.pendingNotice')}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {CHOICES.map(({ kind, icon: Icon }) => (
          <Card key={kind}>
            <CardContent className="flex h-full flex-col gap-3">
              <Icon className="size-8 text-primary" aria-hidden="true" />
              <h2 className="text-lg font-semibold">{t(`applications.choose.${kind}.title`)}</h2>
              <p className="flex-1 text-muted-foreground">{t(`applications.choose.${kind}.text`)}</p>
              {pending ? (
                <Button className="h-11" disabled>
                  {t(`applications.choose.${kind}.button`)}
                </Button>
              ) : (
                <Button asChild className="h-11">
                  <Link to={`/apply/${kind}`}>{t(`applications.choose.${kind}.button`)}</Link>
                </Button>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
