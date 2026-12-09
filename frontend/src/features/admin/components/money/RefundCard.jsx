import { Link } from 'react-router';
import { Check, Send } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import Money from '@/components/common/Money';
import StatusBadge from '@/components/common/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

/** One refund of the queue: what, how much, why, and the next step for its status (approve, then process). */
export default function RefundCard({ refund, onApprove, onProcess }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link to={`/admin/orders/${refund.order_id}`} className="font-semibold text-primary underline-offset-4 hover:underline">
            {refund.order_number}
          </Link>
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant="neutral">{t(`adminMoney.refunds.categories.${refund.category}`, { defaultValue: refund.category })}</Badge>
            <StatusBadge kind="refund" value={refund.status} />
          </span>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <Money value={refund.amount} size="xl" />
          <span className="text-sm text-muted-foreground">
            {t('adminMoney.refunds.ofPaid')} <Money value={refund.payment_amount} size="sm" />
          </span>
        </div>
        <p className="whitespace-pre-wrap break-words">{refund.reason}</p>
        <p className="text-sm text-muted-foreground">
          <DateTime value={refund.created_at} />
          {refund.affects_product_value ? ` · ${t('adminMoney.refunds.lowersShare')}` : ''}
        </p>
        {refund.status === 'failed' && refund.failure_reason && (
          <p className="rounded-md bg-muted p-3 text-sm">
            <span className="font-medium">{t('adminMoney.refunds.failure')}:</span> {refund.failure_reason}
          </p>
        )}
        {refund.status === 'requested' && (
          <Button className="h-11" onClick={() => onApprove(refund)}>
            <Check className="size-5" aria-hidden="true" />
            {t('adminMoney.refunds.approve')}
          </Button>
        )}
        {refund.status === 'approved' && (
          <Button className="h-11" onClick={() => onProcess(refund)}>
            <Send className="size-5" aria-hidden="true" />
            {t('adminMoney.refunds.process')}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
