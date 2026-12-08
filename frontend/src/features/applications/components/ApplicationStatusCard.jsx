import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import StatusBadge from '@/components/common/StatusBadge';
import DateTime from '@/components/common/DateTime';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

/** Status of an application for the home page and the apply page: none / pending / correction requested / rejected / approved. */
export default function ApplicationStatusCard({ application }) {
  const { t } = useTranslation();

  if (!application) {
    return (
      <Card>
        <CardContent className="space-y-3">
          <h2 className="text-lg font-semibold">{t('applications.noneTitle')}</h2>
          <p className="text-muted-foreground">{t('applications.noneText')}</p>
        </CardContent>
      </Card>
    );
  }

  const { kind, status, decision_reason: reason, submitted_at: submittedAt } = application;
  return (
    <Card>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">{t(`applications.kind.${kind}`)}</h2>
          <StatusBadge kind="application" value={status} />
        </div>
        <p className="text-muted-foreground">{t(`applications.statusText.${status}`)}</p>
        {reason && (
          <p>
            <span className="font-medium">{t('applications.reason')}: </span>
            {reason}
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          {t('applications.submittedAt')}: <DateTime value={submittedAt} />
        </p>
        {status === 'correction_requested' && (
          <Button asChild className="h-11">
            <Link to={`/apply/${kind}?resubmit=1`}>{t('applications.fixAndResubmit')}</Link>
          </Button>
        )}
        {status === 'rejected' && (
          <Button asChild variant="outline" className="h-11">
            <Link to="/apply">{t('applications.applyAgain')}</Link>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
