import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Landmark } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import Money from '@/components/common/Money';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { TableSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import CreatePayoutDialog from '@/features/admin/components/payouts/CreatePayoutDialog';
import SettlementBreakdownDialog from '@/features/admin/components/payouts/SettlementBreakdownDialog';
import { useSettlements } from '@/features/admin/payoutApi';
import { SETTLEMENT_VIEWS } from '@/features/admin/payoutSchemas';

const PAGE_SIZE = 20;
const ZERO = /^0+(\.0+)?$/;

/**
 * /admin/settlements: the farmers' statements by view (eligible, held, due), longest waiting first. A statement opens its
 * breakdown, and an eligible one with something left to pay can have a payout recorded for it.
 */
export default function AdminSettlementsPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const view = SETTLEMENT_VIEWS.includes(params.get('status')) ? params.get('status') : '';
  const list = useSettlements({ status: view || undefined, page: Number(params.get('page')) || 1, limit: PAGE_SIZE });
  const [opened, setOpened] = useState(null);
  const [paying, setPaying] = useState(null);

  function onTab(next) {
    setParams(next === 'all' ? {} : { status: next }, { replace: true });
  }

  let body;
  if (list.isPending) body = <TableSkeleton columns={4} />;
  else if (list.isError) body = <ErrorState error={list.error} onRetry={list.refetch} />;
  else if (list.data.items.length === 0) {
    body = <EmptyState icon={Landmark} title={t('adminPayouts.settlements.emptyTitle')} description={t('adminPayouts.settlements.emptyText')} />;
  } else {
    body = (
      <ul className="space-y-3">
        {list.data.items.map((item) => {
          const canPay = item.eligibility === 'eligible' && !ZERO.test(item.outstanding ?? '0');
          const methodReady = item.payout_method_status === 'verified';
          return (
            <li key={item.id}>
              <Card>
                <CardContent className="space-y-3 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">{item.order_number}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={item.eligibility === 'held' ? 'warning' : 'success'}>{t(`adminPayouts.settlements.views.${item.eligibility}`)}</Badge>
                      {item.hold_reason && <Badge variant="neutral">{t(`adminPayouts.settlements.holdReasons.${item.hold_reason}`, { defaultValue: item.hold_reason })}</Badge>}
                      {item.payout_method_status ? (
                        <StatusBadge kind="payoutMethod" value={item.payout_method_status} />
                      ) : (
                        <Badge variant="danger">{t('adminPayouts.settlements.noMethod')}</Badge>
                      )}
                    </div>
                  </div>
                  <dl className="grid grid-cols-3 gap-2 text-sm">
                    <div>
                      <dt className="text-muted-foreground">{t('adminPayouts.settlements.netPayable')}</dt>
                      <dd>
                        <Money value={item.net_payable} className="font-semibold" />
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{t('adminPayouts.settlements.paid')}</dt>
                      <dd>
                        <Money value={item.paid_total} />
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{t('adminPayouts.settlements.outstanding')}</dt>
                      <dd>
                        <Money value={item.outstanding} className="font-semibold" />
                      </dd>
                    </div>
                  </dl>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" className="h-11" onClick={() => setOpened(item)}>
                      {t('adminPayouts.settlements.open')}
                    </Button>
                    {canPay && (
                      <Button
                        className="h-11"
                        onClick={() => (methodReady ? setPaying(item) : toast.error(t('adminPayouts.settlements.methodNotReady')))}
                      >
                        {t('adminPayouts.payouts.create')}
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t('adminPayouts.settlements.title')} subtitle={t('adminPayouts.settlements.subtitle')} />
      <Tabs value={view || 'all'} onValueChange={onTab}>
        <TabsList className="h-auto w-max">
          {['all', ...SETTLEMENT_VIEWS].map((value) => (
            <TabsTrigger key={value} value={value} className="min-h-11 px-3">
              {t(`adminPayouts.settlements.views.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {body}
      <Pagination pagination={list.data?.pagination} />
      <SettlementBreakdownDialog settlement={opened} onClose={() => setOpened(null)} />
      {paying && <CreatePayoutDialog open onOpenChange={(next) => !next && setPaying(null)} settlement={paying} onCreated={() => toast.success(t('adminPayouts.payouts.created'))} />}
    </div>
  );
}
