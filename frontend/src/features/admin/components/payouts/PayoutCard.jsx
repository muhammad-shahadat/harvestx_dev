import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import Money from '@/components/common/Money';
import StatusBadge from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { formatDate } from '@/lib/format';
import { useLang } from '@/hooks/useLang';
import { payoutActions } from '@/features/admin/payoutSchemas';

/** One payout and the buttons its status allows (start, mark paid, mark failed, reverse, or retry for a failed or reversed one). */
export default function PayoutCard({ payout, onAction }) {
  const { t } = useTranslation();
  const lang = useLang();
  const actions = payoutActions(payout.status);
  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2">
            <Money value={payout.amount} className="text-lg font-semibold" />
            <StatusBadge kind="payout" value={payout.status} />
          </p>
          <Link to={`/admin/orders/${payout.order_id}`} className="text-sm text-primary underline">
            {t('adminPayouts.payouts.viewOrder')}
          </Link>
        </div>
        <dl className="grid gap-1 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">{t('adminPayouts.payouts.channel')}</dt>
            <dd>{t(`adminPayouts.methods.kinds.${payout.channel}`, { defaultValue: payout.channel })}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t('adminPayouts.payouts.attempt')}</dt>
            <dd className="tabular-nums">{payout.attempt_no}</dd>
          </div>
          {payout.reference && (
            <div>
              <dt className="text-muted-foreground">{t('adminPayouts.payouts.reference')}</dt>
              <dd className="break-words" dir="ltr">
                {payout.reference}
              </dd>
            </div>
          )}
          {payout.paid_on && (
            <div>
              <dt className="text-muted-foreground">{t('adminPayouts.payouts.paidOn')}</dt>
              <dd>{formatDate(payout.paid_on, lang)}</dd>
            </div>
          )}
          {payout.reason && (
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">{t('adminPayouts.payouts.reasonShown')}</dt>
              <dd className="break-words">{payout.reason}</dd>
            </div>
          )}
          <div>
            <dt className="text-muted-foreground">{t('adminPayouts.payouts.recorded')}</dt>
            <dd>
              <DateTime value={payout.created_at} />
            </dd>
          </div>
        </dl>
        {actions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {actions.map((action) => (
              <Button
                key={action}
                className="h-11"
                variant={action === 'fail' || action === 'reverse' ? 'destructive' : action === 'retry' ? 'outline' : 'default'}
                onClick={() => onAction(action, payout)}
              >
                {t(`adminPayouts.payouts.actions.${action}`)}
              </Button>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
