import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import DateTime from '@/components/common/DateTime';
import StatusBadge from '@/components/common/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useUpdateSupportRequest } from '@/features/admin/payoutApi';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import SupportAttachmentList from '@/features/support/components/SupportAttachmentList';
import { SUPPORT_STATUSES } from '@/features/support/api';
import { useAuthStore } from '@/stores/authStore';
import { cn } from '@/lib/utils';

/** Status and assignee of a request. The assignee is the staff member pressing "Assign to me", or nobody ("Take off"). */
export function SupportManageCard({ request }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const me = useAuthStore((state) => state.user?.id);
  const update = useUpdateSupportRequest();
  const mine = request.assigned_to && request.assigned_to === me;

  function change(body) {
    update.mutate(
      { id: request.id, ...body },
      { onSuccess: () => toast.success(t('adminPayouts.support.updated')), onError: (err) => toast.error(errorMessage(err)) },
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('adminPayouts.support.manage')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="support-status">{t('adminPayouts.support.status')}</Label>
          <Select value={request.status} onValueChange={(status) => status !== request.status && change({ status })} disabled={update.isPending}>
            <SelectTrigger id="support-status" className="h-11 w-full sm:w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SUPPORT_STATUSES.map((value) => (
                <SelectItem key={value} value={value}>
                  {t(`status.support.${value}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium">{t('adminPayouts.support.assignee')}</p>
          <p className="text-sm">{request.assignee_name ?? t('adminPayouts.support.nobody')}</p>
          <div className="flex flex-wrap gap-2">
            {!mine && (
              <Button variant="outline" className="h-11" disabled={update.isPending || !me} onClick={() => change({ assigned_to: me })}>
                {t('adminPayouts.support.assignMe')}
              </Button>
            )}
            {request.assigned_to && (
              <Button variant="outline" className="h-11" disabled={update.isPending} onClick={() => change({ assigned_to: null })}>
                {t('adminPayouts.support.unassign')}
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/** The thread as staff read it: the requester's messages and the staff replies. */
export function SupportStaffThread({ request }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('support.thread.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="space-y-3">
          {request.messages.map((message) => (
            <li key={message.id} className={cn('space-y-2 rounded-lg border p-3', message.is_staff && 'border-primary/40 bg-accent')} data-staff={message.is_staff ? 'true' : undefined}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 font-medium">
                  {message.is_staff ? (
                    <>
                      {t('adminPayouts.support.staffReply')}
                      <Badge variant="info">{t('support.author.staffBadge')}</Badge>
                    </>
                  ) : (
                    request.requester?.full_name
                  )}
                </p>
                <p className="text-sm text-muted-foreground">
                  <DateTime value={message.created_at} />
                </p>
              </div>
              <p className="whitespace-pre-wrap break-words">{message.body}</p>
              <SupportAttachmentList requestId={request.id} items={message.attachments} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/** Who asked: name, role and account state (no contact details come with a request). */
export function SupportRequesterLine({ request }) {
  const { t } = useTranslation();
  const who = request.requester;
  if (!who) return null;
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-medium">{who.full_name}</span>
      <span className="text-muted-foreground">{t(`account.roles.${who.role}`, { defaultValue: who.role })}</span>
      <StatusBadge kind="account" value={who.account_status} />
    </p>
  );
}
