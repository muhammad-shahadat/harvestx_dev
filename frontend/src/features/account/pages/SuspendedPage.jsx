import { Link } from 'react-router';
import { ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SUPPORT_READY } from '@/features/account/accountLinks';
import { useMe } from '@/features/auth/api';
import { useNotifications } from '@/features/notifications/api';

/**
 * /account/suspended: what a suspended account can and cannot do.
 * GET /users/me has no suspension reason (backend gap), so the reason is read from the newest `account.suspended`
 * notification in the latest notifications, when there is one.
 */
export default function SuspendedPage() {
  const { t } = useTranslation();
  const me = useMe();
  const notifications = useNotifications();
  const reason = notifications.data?.pages
    .flatMap((page) => page.items)
    .find((n) => n.type === 'account.suspended')?.params?.reason;

  if (me.isPending) return <PageSkeleton />;
  if (me.isError) return <ErrorState error={me.error} onRetry={me.refetch} />;

  const suspended = me.data.account_status === 'suspended';
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title={t('account.suspendedTitle')}
        backTo="/account"
        badge={<StatusBadge kind="account" value={me.data.account_status} />}
      />
      <Alert className="bg-warning-bg text-warning">
        <ShieldAlert aria-hidden="true" />
        <AlertTitle>{suspended ? t('account.suspendedNow') : t('account.notSuspended')}</AlertTitle>
        <AlertDescription className="text-warning">
          {suspended ? t('account.suspendedExplain') : t('account.notSuspendedExplain')}
        </AlertDescription>
      </Alert>
      {suspended && reason && (
        <p>
          <span className="font-medium">{t('account.suspendedReason')}: </span>
          {reason}
        </p>
      )}
      {suspended && (
        <ul className="list-disc space-y-1 ps-6">
          <li>{t('account.canDo')}</li>
          <li>{t('account.cannotDo')}</li>
        </ul>
      )}
      <div className="flex flex-wrap gap-3">
        {SUPPORT_READY && (
          <Button asChild className="h-11">
            <Link to="/support">{t('account.contactSupport')}</Link>
          </Button>
        )}
        <Button asChild variant="outline" className="h-11">
          <Link to="/account">{t('nav.account')}</Link>
        </Button>
      </div>
    </div>
  );
}
