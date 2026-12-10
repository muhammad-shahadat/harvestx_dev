import { Hourglass, Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import KeyValueList from '@/components/common/KeyValueList';
import Money from '@/components/common/Money';
import PricePerUnit from '@/components/common/PricePerUnit';
import Quantity from '@/components/common/Quantity';
import StatusBadge from '@/components/common/StatusBadge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useOrderSettlement } from '@/features/payouts/api';
import { ratePercent, settlementWaitingKind } from '@/features/payouts/settlementView';
import { useLang } from '@/hooks/useLang';
import { toLocaleDigits } from '@/lib/format';

function PayoutRow({ payout }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 p-3">
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">
          <DateTime value={payout.paid_on ?? payout.created_at} />
        </p>
        {payout.channel && <p className="text-sm">{payout.channel}</p>}
        {payout.reason && <p className="text-sm text-muted-foreground">{payout.reason}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge kind="payout" value={payout.status} />
        <Money value={payout.amount} />
      </div>
    </li>
  );
}

/**
 * The farmer's settlement for one order, everything from the server: the product value, the commission, what was taken
 * off, the net payable, why it is held (when it is), and the payouts so far. Delivery and platform charges are never
 * taken from the farmer, and the card says so. Before the statement exists it says what it waits for.
 */
export default function SettlementCard({ order, unit }) {
  const { t } = useTranslation();
  const lang = useLang();
  const query = useOrderSettlement(order.id);
  const settlement = query.data;

  let body;
  if (query.isPending) {
    body = <Skeleton className="h-40 w-full" />;
  } else if (query.isError) {
    body = <ErrorState error={query.error} onRetry={query.refetch} />;
  } else if (!settlement) {
    body = (
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <Hourglass className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        {t(`payouts.settlement.waiting.${settlementWaitingKind(order)}`)}
      </p>
    );
  } else {
    const held = settlement.eligibility === 'held';
    body = (
      <>
        {held && (
          <Alert role="status">
            <Hourglass aria-hidden="true" />
            <AlertTitle>{t('payouts.settlement.held.title')}</AlertTitle>
            <AlertDescription>
              {t(`payouts.settlement.held.${settlement.hold_reason}`, {
                defaultValue: t('payouts.settlement.held.other'),
              })}
            </AlertDescription>
          </Alert>
        )}
        <p className="text-sm text-muted-foreground">
          {t(`payouts.settlement.basis.${settlement.quantity_basis}`, { defaultValue: '' })}
        </p>
        <KeyValueList
          items={[
            { label: t('payouts.settlement.quantity'), value: <Quantity value={settlement.quantity} unit={unit} /> },
            { label: t('payouts.settlement.unitPrice'), value: <PricePerUnit value={settlement.unit_price} unit={unit} /> },
            { label: t('payouts.settlement.productValue'), value: <Money value={settlement.product_value} /> },
            {
              label: t('payouts.settlement.commission', {
                rate: toLocaleDigits(ratePercent(settlement.commission_rate), lang),
              }),
              value: <Money value={settlement.commission_amount} />,
            },
            { label: t('payouts.settlement.refunds'), value: <Money value={settlement.refunds_deducted} /> },
            { label: t('payouts.settlement.adjustments'), value: <Money value={settlement.adjustments_deducted} /> },
            {
              label: t('payouts.settlement.net'),
              value: <Money value={settlement.net_payable} size="lg" />,
            },
          ]}
        />
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">{t('payouts.settlement.payoutsTitle')}</h3>
          <KeyValueList
            items={[
              { label: t('payouts.settlement.paid'), value: <Money value={settlement.paid_total} /> },
              { label: t('payouts.settlement.inProgress'), value: <Money value={settlement.in_progress_total} /> },
              { label: t('payouts.settlement.outstanding'), value: <Money value={settlement.outstanding} /> },
            ]}
          />
          {settlement.payouts.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('payouts.settlement.noPayouts')}</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {settlement.payouts.map((payout) => (
                <PayoutRow key={payout.id} payout={payout} />
              ))}
            </ul>
          )}
        </section>
      </>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-lg">
          {t('payouts.settlement.title')}
          {settlement && (
            <Badge variant={settlement.eligibility === 'held' ? 'warning' : 'success'}>
              {t(`payouts.settlement.eligibility.${settlement.eligibility}`, { defaultValue: settlement.eligibility })}
            </Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {body}
        <p className="flex items-start gap-2 rounded-md bg-secondary p-3 text-sm">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {t('payouts.settlement.noCharges')}
        </p>
      </CardContent>
    </Card>
  );
}
