import { useState } from 'react';
import { useParams } from 'react-router';
import { Ban, PauseCircle, PlayCircle, ShieldOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import KeyValueList from '@/components/common/KeyValueList';
import LoadingButton from '@/components/common/LoadingButton';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAdminUser, useUserAction } from '@/features/admin/api';
import { userActions } from '@/features/admin/userActions';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useAccess } from '@/features/auth/useAccess';
import { PERMISSIONS } from '@/lib/constants';
import { isApiError } from '@/lib/errors';

const ACTION_ICONS = { suspend: PauseCircle, ban: Ban, reinstate: PlayCircle, 'withdraw-verification': ShieldOff };
const DESTRUCTIVE = ['ban', 'suspend', 'withdraw-verification'];

/** /admin/users/:id: profile, mobile, restriction history and the actions that fit the account's state. */
export default function AdminUserDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const errorMessage = useErrorMessage();
  const { can } = useAccess();
  const user = useAdminUser(id);
  const act = useUserAction();
  const [action, setAction] = useState(null);

  if (user.isPending) return <PageSkeleton />;
  if (user.isError) {
    return isApiError(user.error) && user.error.status === 404 ? (
      <NotFoundState />
    ) : (
      <ErrorState error={user.error} onRetry={user.refetch} />
    );
  }

  const data = user.data;
  const actions = userActions(data, { canApprove: can(PERMISSIONS.APPROVALS) });

  function run(reason) {
    act.mutate(
      { id, action, reason },
      {
        onSuccess: () => {
          setAction(null);
          toast.success(t(`admin.users.actions.${action}.done`));
        },
        onError: (err) => {
          setAction(null);
          toast.error(errorMessage(err));
        },
      },
    );
  }

  const profile = [
    { label: t('admin.users.email'), value: <span className="break-all">{data.email}</span> },
    { label: t('admin.users.mobile'), value: data.mobile_number },
    { label: t('admin.users.role'), value: t(`account.roles.${data.role}`) },
    { label: t('admin.users.language'), value: data.preferred_language ? t(`admin.users.languages.${data.preferred_language}`, { defaultValue: data.preferred_language }) : null },
    { label: t('admin.users.emailVerified'), value: data.email_verified_at ? <DateTime value={data.email_verified_at} /> : t('common.no') },
    { label: t('admin.users.lastLogin'), value: data.last_login_at ? <DateTime value={data.last_login_at} /> : null },
    { label: t('admin.users.joined'), value: <DateTime value={data.created_at} /> },
    { label: t('admin.users.verifiedFarmer'), value: data.farmer_profile?.verified_at ? <DateTime value={data.farmer_profile.verified_at} /> : null },
    { label: t('admin.users.business'), value: data.buyer_profile?.business_name },
    { label: t('admin.users.contactPerson'), value: data.buyer_profile?.contact_person },
    { label: t('admin.users.businessMobile'), value: data.buyer_profile?.business_mobile },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={data.full_name}
        subtitle={t(`account.roles.${data.role}`)}
        backTo="/admin/users"
        badge={<StatusBadge kind="account" value={data.account_status} />}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>{t('admin.users.profile')}</CardTitle>
            </CardHeader>
            <CardContent>
              <KeyValueList items={profile} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t('admin.users.history')}</CardTitle>
            </CardHeader>
            <CardContent>
              {data.restrictions.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('admin.users.noHistory')}</p>
              ) : (
                <ul className="divide-y">
                  {data.restrictions.map((item) => (
                    <li key={item.id} className="space-y-1 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{t(`admin.users.restriction.${item.action}`, { defaultValue: item.action })}</span>
                        <span className="text-sm text-muted-foreground">
                          <DateTime value={item.created_at} />
                        </span>
                      </div>
                      <p className="break-words text-sm">{item.reason}</p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <aside className="lg:self-start">
          <Card>
            <CardHeader>
              <CardTitle>{t('admin.users.actionsTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {actions.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t(data.role === 'admin' || data.role === 'logistics_operator' ? 'admin.users.staffNote' : 'admin.users.noActions')}
                </p>
              ) : (
                actions.map((name) => {
                  const Icon = ACTION_ICONS[name];
                  return (
                    <LoadingButton
                      key={name}
                      variant={DESTRUCTIVE.includes(name) ? 'destructive' : 'default'}
                      className="h-11 w-full"
                      disabled={act.isPending}
                      onClick={() => setAction(name)}
                    >
                      <Icon className="size-5" aria-hidden="true" />
                      {t(`admin.users.actions.${name}.button`)}
                    </LoadingButton>
                  );
                })
              )}
            </CardContent>
          </Card>
        </aside>
      </div>

      {action && (
        <ConfirmDialog
          requireReason
          destructive={DESTRUCTIVE.includes(action)}
          open
          onOpenChange={(open) => !open && setAction(null)}
          title={t(`admin.users.actions.${action}.title`)}
          description={t(`admin.users.actions.${action}.text`, { name: data.full_name })}
          confirmText={t(`admin.users.actions.${action}.button`)}
          pending={act.isPending}
          onConfirm={run}
        />
      )}
    </div>
  );
}
