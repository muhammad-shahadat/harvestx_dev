import { Link, useSearchParams } from 'react-router';
import { Package } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { CardGridSkeleton } from '@/components/common/Skeletons';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useUnitFor } from '@/features/listings/unitLookup';
import { useOrders } from '@/features/orders/api';
import OrderCard from '@/features/orders/components/OrderCard';
import { ORDER_TABS, OTHER_STATUSES, statusFromParam, tabOf } from '@/features/orders/orderTabs';
import { ROLES } from '@/lib/constants';
import { useAuthStore } from '@/stores/authStore';

/**
 * /orders: the user's orders as buyer or farmer. The server filters by one order status only, so each tab is one
 * status (kept in the URL as `status=`); "Other" is a select for the statuses without a tab.
 */
export default function OrdersPage() {
  const { t } = useTranslation();
  const role = useAuthStore((s) => s.user?.role);
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const status = statusFromParam(params.get('status'));
  const tab = tabOf(status);
  const orders = useOrders({ status, page });
  const unitFor = useUnitFor();

  function chooseStatus(next) {
    const copy = new URLSearchParams(params);
    copy.delete('page');
    if (next) copy.set('status', next);
    else copy.delete('status');
    setParams(copy);
  }

  function onTab(value) {
    if (value === 'other') chooseStatus(OTHER_STATUSES[0]);
    else chooseStatus(value === 'all' ? null : value);
  }

  let body;
  if (orders.isPending) {
    body = <CardGridSkeleton count={4} />;
  } else if (orders.isError) {
    body = <ErrorState error={orders.error} onRetry={orders.refetch} />;
  } else if (orders.data.items.length === 0) {
    body = (
      <EmptyState
        icon={Package}
        title={status ? t('orders.emptyStatus') : t('orders.empty')}
        description={
          status
            ? t('orders.emptyStatusHelp')
            : t(`orders.emptyHelp.${role === ROLES.FARMER ? 'farmer' : 'buyer'}`)
        }
        action={
          !status && role === ROLES.BUYER ? (
            <Button asChild className="h-11">
              <Link to="/browse">{t('orders.openSoon.browse')}</Link>
            </Button>
          ) : undefined
        }
      />
    );
  } else {
    body = (
      <ul className="grid gap-4 lg:grid-cols-2">
        {orders.data.items.map((order) => (
          <OrderCard key={order.id} order={order} unit={unitFor(order)} />
        ))}
      </ul>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t('orders.title')} subtitle={t('orders.subtitle')} />
      <Tabs value={tab} onValueChange={onTab}>
        <div className="overflow-x-auto pb-1">
          <TabsList className="h-auto w-max">
            {[...ORDER_TABS, 'other'].map((key) => (
              <TabsTrigger key={key} value={key} className="min-h-11 px-3">
                {t(`orders.tabs.${key}`)}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </Tabs>
      {tab === 'other' && (
        <div className="max-w-xs space-y-2">
          <label htmlFor="orders-other" className="text-sm font-medium">
            {t('orders.otherLabel')}
          </label>
          <Select value={status} onValueChange={chooseStatus}>
            <SelectTrigger id="orders-other" className="h-11 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {OTHER_STATUSES.map((value) => (
                <SelectItem key={value} value={value}>
                  {t(`status.order.${value}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {body}
      {orders.data && <Pagination pagination={orders.data.pagination} />}
    </div>
  );
}
