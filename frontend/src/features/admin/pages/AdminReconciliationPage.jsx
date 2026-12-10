import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Plus, Scale } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import FilterBar from '@/components/common/FilterBar';
import Money from '@/components/common/Money';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { TableSkeleton } from '@/components/common/Skeletons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RecordDiscrepancyDialog, ResolveItemDialog } from '@/features/admin/components/payouts/ReconciliationDialogs';
import { useReconciliationItems } from '@/features/admin/payoutApi';
import { ITEM_STATUSES, RECORD_TYPES } from '@/features/admin/payoutSchemas';

const PAGE_SIZE = 20;

/** /admin/reconciliation: differences between our records and the payment provider's. Open ones first; resolving needs a note. */
export default function AdminReconciliationPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const status = ITEM_STATUSES.includes(params.get('status')) ? params.get('status') : '';
  const list = useReconciliationItems({
    status: status || undefined,
    record_type: RECORD_TYPES.includes(params.get('record_type')) ? params.get('record_type') : undefined,
    page: Number(params.get('page')) || 1,
    limit: PAGE_SIZE,
  });
  const [creating, setCreating] = useState(false);
  const [resolving, setResolving] = useState(null);

  function onTab(next) {
    const copy = new URLSearchParams(params);
    if (next === 'all') copy.delete('status');
    else copy.set('status', next);
    copy.delete('page');
    setParams(copy, { replace: true });
  }

  let body;
  if (list.isPending) body = <TableSkeleton columns={4} />;
  else if (list.isError) body = <ErrorState error={list.error} onRetry={list.refetch} />;
  else if (list.data.items.length === 0) {
    body = <EmptyState icon={Scale} title={t('adminPayouts.reconciliation.emptyTitle')} description={t('adminPayouts.reconciliation.emptyText')} />;
  } else {
    body = (
      <ul className="space-y-3">
        {list.data.items.map((item) => (
          <li key={item.id}>
            <Card>
              <CardContent className="space-y-3 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2 font-medium">
                    {t(`adminPayouts.reconciliation.types.${item.record_type}`)}
                    {item.record?.order_number && <span className="text-muted-foreground">· {item.record.order_number}</span>}
                  </p>
                  <Badge variant={item.status === 'open' ? 'warning' : 'success'}>{t(`adminPayouts.reconciliation.statuses.${item.status}`)}</Badge>
                </div>
                <p className="break-words">{item.discrepancy}</p>
                <dl className="grid gap-1 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-muted-foreground">{t('adminPayouts.reconciliation.systemAmount')}</dt>
                    <dd>
                      <Money value={item.system_amount} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">{t('adminPayouts.reconciliation.providerAmount')}</dt>
                    <dd>{item.provider_amount ? <Money value={item.provider_amount} /> : '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">{t('adminPayouts.reconciliation.providerRef')}</dt>
                    <dd className="break-words" dir="ltr">
                      {item.provider_ref ?? '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">{t('adminPayouts.reconciliation.opened')}</dt>
                    <dd>
                      <DateTime value={item.created_at} />
                    </dd>
                  </div>
                </dl>
                {item.status === 'resolved' ? (
                  <div className="rounded-md bg-secondary p-3 text-sm">
                    <p className="font-medium">{t('adminPayouts.reconciliation.resolvedBy', { name: item.resolved_by_name ?? '—' })}</p>
                    <p className="break-words">{item.resolution_note}</p>
                  </div>
                ) : (
                  <Button className="h-11" onClick={() => setResolving(item)}>
                    {t('adminPayouts.reconciliation.resolve')}
                  </Button>
                )}
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('adminPayouts.reconciliation.title')}
        subtitle={t('adminPayouts.reconciliation.subtitle')}
        actions={
          <Button className="h-11" onClick={() => setCreating(true)}>
            <Plus className="size-5" aria-hidden="true" />
            {t('adminPayouts.reconciliation.create')}
          </Button>
        }
      />
      <Tabs value={status || 'all'} onValueChange={onTab}>
        <TabsList className="h-auto w-max">
          {['all', ...ITEM_STATUSES].map((value) => (
            <TabsTrigger key={value} value={value} className="min-h-11 px-3">
              {value === 'all' ? t('adminPayouts.reconciliation.all') : t(`adminPayouts.reconciliation.statuses.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <FilterBar
        hideSearch
        selects={[
          {
            param: 'record_type',
            label: t('adminPayouts.reconciliation.allTypes'),
            options: RECORD_TYPES.map((value) => ({ value, label: t(`adminPayouts.reconciliation.types.${value}`) })),
          },
        ]}
      />
      {body}
      <Pagination pagination={list.data?.pagination} />
      {creating && <RecordDiscrepancyDialog open onOpenChange={(next) => !next && setCreating(false)} />}
      <ResolveItemDialog item={resolving} onClose={() => setResolving(null)} />
    </div>
  );
}
