import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Banknote, Eye } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { TableSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import RevealNumberDialog from '@/features/admin/components/payouts/RevealNumberDialog';
import { usePayoutMethods, useRejectPayoutMethod, useVerifyPayoutMethod } from '@/features/admin/payoutApi';
import { PAYOUT_METHOD_STATUSES, PAYOUT_REASON_MAX } from '@/features/admin/payoutSchemas';
import { useErrorMessage } from '@/features/admin/useErrorMessage';

const PAGE_SIZE = 20;

/**
 * /admin/payout-methods: the farmers' payout accounts waiting for a check (tabs for the others). Each shows the last four
 * digits only; "Show full number" asks for a reason, shows the number in a dialog and forgets it when the dialog closes.
 * Verify and reject change what the farmer can be paid to.
 */
export default function AdminPayoutMethodsPage() {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const [params, setParams] = useSearchParams();
  const status = PAYOUT_METHOD_STATUSES.includes(params.get('status')) ? params.get('status') : 'pending_verification';
  const list = usePayoutMethods({ status, page: Number(params.get('page')) || 1, limit: PAGE_SIZE });
  const verify = useVerifyPayoutMethod();
  const reject = useRejectPayoutMethod();
  const [verifying, setVerifying] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [revealing, setRevealing] = useState(null);

  async function run(action, args, done) {
    try {
      await action.mutateAsync(args);
      toast.success(done);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  let body;
  if (list.isPending) body = <TableSkeleton columns={4} />;
  else if (list.isError) body = <ErrorState error={list.error} onRetry={list.refetch} />;
  else if (list.data.items.length === 0) {
    body = <EmptyState icon={Banknote} title={t('adminPayouts.methods.emptyTitle')} description={t('adminPayouts.methods.emptyText')} />;
  } else {
    body = (
      <ul className="space-y-3">
        {list.data.items.map((method) => (
          <li key={method.id}>
            <Card>
              <CardContent className="space-y-3 py-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium break-words">{method.farmer_name}</p>
                    <p className="text-sm text-muted-foreground">
                      {t(`adminPayouts.methods.kinds.${method.kind}`)} · {method.provider}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {method.farmer_account_status && method.farmer_account_status !== 'active' && (
                      <StatusBadge kind="account" value={method.farmer_account_status} />
                    )}
                    <StatusBadge kind="payoutMethod" value={method.status} />
                  </div>
                </div>
                <dl className="grid gap-1 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-muted-foreground">{t('adminPayouts.methods.accountName')}</dt>
                    <dd className="break-words">{method.account_name}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">{t('adminPayouts.methods.accountNumber')}</dt>
                    <dd dir="ltr" className="tabular-nums">
                      {t('adminPayouts.methods.endingIn', { last4: method.account_last4 })}
                    </dd>
                  </div>
                  {method.branch && (
                    <div>
                      <dt className="text-muted-foreground">{t('adminPayouts.methods.branch')}</dt>
                      <dd className="break-words">{method.branch}</dd>
                    </div>
                  )}
                  {method.routing_number && (
                    <div>
                      <dt className="text-muted-foreground">{t('adminPayouts.methods.routing')}</dt>
                      <dd dir="ltr" className="tabular-nums">
                        {method.routing_number}
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-muted-foreground">{t('adminPayouts.methods.sent')}</dt>
                    <dd>
                      <DateTime value={method.created_at} />
                    </dd>
                  </div>
                </dl>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" className="h-11" onClick={() => setRevealing(method)}>
                    <Eye className="size-5" aria-hidden="true" />
                    {t('adminPayouts.methods.show')}
                  </Button>
                  {method.status === 'pending_verification' && (
                    <>
                      <Button className="h-11" onClick={() => setVerifying(method)}>
                        {t('adminPayouts.methods.verify')}
                      </Button>
                      <Button variant="destructive" className="h-11" onClick={() => setRejecting(method)}>
                        {t('adminPayouts.methods.reject')}
                      </Button>
                    </>
                  )}
                  {method.status === 'verified' && <Badge variant="success">{t('adminPayouts.methods.canBePaid')}</Badge>}
                </div>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t('adminPayouts.methods.title')} subtitle={t('adminPayouts.methods.subtitle')} />
      <Tabs value={status} onValueChange={(next) => setParams({ status: next }, { replace: true })}>
        <TabsList className="h-auto w-max">
          {PAYOUT_METHOD_STATUSES.map((value) => (
            <TabsTrigger key={value} value={value} className="min-h-11 px-3">
              {t(`status.payoutMethod.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {body}
      <Pagination pagination={list.data?.pagination} />
      {revealing && <RevealNumberDialog method={revealing} onClose={() => setRevealing(null)} />}
      <ConfirmDialog
        open={Boolean(verifying)}
        onOpenChange={(next) => !next && setVerifying(null)}
        title={t('adminPayouts.methods.verifyTitle')}
        description={verifying && t('adminPayouts.methods.verifyText', { name: verifying.farmer_name, last4: verifying.account_last4 })}
        confirmText={t('adminPayouts.methods.verify')}
        askReason
        reasonLabel={t('adminPayouts.methods.noteOptional')}
        reasonMaxLength={PAYOUT_REASON_MAX}
        pending={verify.isPending}
        onConfirm={async (reason) => {
          await run(verify, { id: verifying.id, reason }, t('adminPayouts.methods.verified'));
          setVerifying(null);
        }}
      />
      <ConfirmDialog
        open={Boolean(rejecting)}
        onOpenChange={(next) => !next && setRejecting(null)}
        title={t('adminPayouts.methods.rejectTitle')}
        description={rejecting && t('adminPayouts.methods.rejectText', { name: rejecting.farmer_name })}
        confirmText={t('adminPayouts.methods.reject')}
        destructive
        requireReason
        reasonMaxLength={PAYOUT_REASON_MAX}
        pending={reject.isPending}
        onConfirm={async (reason) => {
          await run(reject, { id: rejecting.id, reason }, t('adminPayouts.methods.rejected'));
          setRejecting(null);
        }}
      />
    </div>
  );
}
