import { useTranslation } from 'react-i18next';
import ErrorState from '@/components/common/ErrorState';
import KeyValueList from '@/components/common/KeyValueList';
import Money from '@/components/common/Money';
import StatusBadge from '@/components/common/StatusBadge';
import DateTime from '@/components/common/DateTime';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useStaffSettlement } from '@/features/admin/payoutApi';
import { ratePercent } from '@/features/payouts/settlementView';

/** The statement of one order as the server computed it (GET /orders/:id/settlement) with every payout attempt. Nothing is added up here. */
export default function SettlementBreakdownDialog({ settlement, onClose }) {
  const { t } = useTranslation();
  const query = useStaffSettlement(settlement?.order_id, Boolean(settlement));
  const data = query.data;
  return (
    <Dialog open={Boolean(settlement)} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('adminPayouts.settlements.breakdownTitle', { number: settlement?.order_number })}</DialogTitle>
          <DialogDescription>{t('adminPayouts.settlements.breakdownText')}</DialogDescription>
        </DialogHeader>
        {query.isPending && <Skeleton className="h-48 w-full" />}
        {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
        {data && (
          <div className="space-y-4">
            <KeyValueList
              items={[
                { label: t('adminPayouts.settlements.basis'), value: t(`payouts.settlement.basis.${data.quantity_basis}`, { defaultValue: '' }) },
                { label: t('adminPayouts.settlements.productValue'), value: <Money value={data.product_value} /> },
                {
                  label: t('adminPayouts.settlements.commission', { rate: ratePercent(data.commission_rate) }),
                  value: <Money value={data.commission_amount} />,
                },
                { label: t('adminPayouts.settlements.refunds'), value: <Money value={data.refunds_deducted} /> },
                { label: t('adminPayouts.settlements.adjustments'), value: <Money value={data.adjustments_deducted} /> },
                { label: t('adminPayouts.settlements.netPayable'), value: <Money value={data.net_payable} className="font-semibold" /> },
                { label: t('adminPayouts.settlements.paid'), value: <Money value={data.paid_total} /> },
                { label: t('adminPayouts.settlements.inProgress'), value: <Money value={data.in_progress_total} /> },
                { label: t('adminPayouts.settlements.outstanding'), value: <Money value={data.outstanding} className="font-semibold" /> },
                {
                  label: t('adminPayouts.settlements.eligibility'),
                  value: (
                    <span>
                      {t(`adminPayouts.settlements.views.${data.eligibility}`)}
                      {data.hold_reason ? ` · ${t(`adminPayouts.settlements.holdReasons.${data.hold_reason}`, { defaultValue: data.hold_reason })}` : ''}
                    </span>
                  ),
                },
              ]}
            />
            <section aria-label={t('adminPayouts.settlements.attempts')} className="space-y-2">
              <h3 className="font-medium">{t('adminPayouts.settlements.attempts')}</h3>
              {data.payouts.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('adminPayouts.settlements.noAttempts')}</p>
              ) : (
                <ul className="space-y-2">
                  {data.payouts.map((payout) => (
                    <li key={payout.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                      <span className="flex items-center gap-2">
                        <StatusBadge kind="payout" value={payout.status} />
                        <Money value={payout.amount} className="font-medium" />
                      </span>
                      <DateTime value={payout.created_at} className="text-muted-foreground" />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
