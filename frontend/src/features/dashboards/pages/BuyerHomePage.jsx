import { Link } from 'react-router';
import { ClipboardList, CreditCard, MessageCircle, Plus, Truck, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ErrorState from '@/components/common/ErrorState';
import Money from '@/components/common/Money';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatCard from '@/components/common/StatCard';
import StatusBadge from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { RecentList, StatusChart, rowClass } from '@/features/dashboards/components/DashboardParts';
import { useBuyerDashboard } from '@/features/dashboards/api';
import { buyerCards, inDeliveryCount, openRequestCount } from '@/features/dashboards/buyerDashboard';
import { countRows, payoutRows } from '@/features/dashboards/farmerDashboard';
import { requestStatus } from '@/features/demand/demandRules';
import { useLang } from '@/hooks/useLang';
import { formatMoney, pickName, toLocaleDigits } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';

/** Payment amounts by status as one card: the server's strings, one line each. */
function PaymentsCard({ totals }) {
  const { t } = useTranslation();
  return (
    <StatCard
      label={t('buyerHome.cards.payments')}
      icon={Wallet}
      value={
        totals.length === 0 ? (
          toLocaleDigits(0)
        ) : (
          <span className="block space-y-0.5 text-base font-medium">
            {totals.map((row) => (
              <span key={row.status} className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-normal text-muted-foreground">{t(`status.payment.${row.status}`, { defaultValue: row.status })}</span>
                <Money value={row.total_amount} size="md" />
              </span>
            ))}
          </span>
        )
      }
    />
  );
}

/** /buyer: counts, charts, the newest items and the "Post a demand request" call to action. */
export default function BuyerHomePage() {
  const { t } = useTranslation();
  const lang = useLang();
  const user = useAuthStore((s) => s.user);
  const dashboard = useBuyerDashboard();

  if (dashboard.isPending) return <PageSkeleton />;
  if (dashboard.isError) return <ErrorState error={dashboard.error} onRetry={dashboard.refetch} />;

  const data = dashboard.data;
  const cards = buyerCards(data);
  const n = (value) => toLocaleDigits(value ?? 0, lang);
  const cardProps = {
    awaitingPayment: { label: t('buyerHome.cards.awaitingPayment'), value: n(data.orders?.counts?.awaiting_payment), icon: CreditCard, to: '/orders?status=awaiting_payment' },
    inDelivery: { label: t('buyerHome.cards.inDelivery'), value: n(inDeliveryCount(data.deliveries?.counts)), icon: Truck, to: '/orders' },
    unread: { label: t('buyerHome.cards.unread'), value: n(data.conversations?.unread_count), icon: MessageCircle, to: '/chats' },
    demand: { label: t('buyerHome.cards.demand'), value: n(openRequestCount(data.demand_requests?.counts)), icon: ClipboardList, to: '/buyer/demand-requests' },
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('home.welcome', { name: user?.full_name ?? '' })}
        subtitle={t('buyerHome.subtitle')}
        actions={
          <Button asChild className="h-11 gap-2">
            <Link to="/buyer/demand-requests/new">
              <Plus className="size-5" aria-hidden="true" />
              {t('demand.post')}
            </Link>
          </Button>
        }
      />

      {cards.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((key) =>
            key === 'payments' ? <PaymentsCard key={key} totals={data.payments.totals} /> : <StatCard key={key} {...cardProps[key]} />,
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {data.orders?.counts && (
          <StatusChart title={t('buyerHome.charts.orders')} kind="order" rows={countRows(data.orders.counts)} valueKey="count" format={(row, value) => n(value)} />
        )}
        {Array.isArray(data.payments?.totals) && (
          <StatusChart
            title={t('buyerHome.charts.payments')}
            kind="payment"
            rows={payoutRows(data.payments.totals)}
            valueKey="amount"
            format={(row) => formatMoney(row.text, lang)}
          />
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {data.orders?.items && (
          <RecentList title={t('buyerHome.lists.orders')} seeAll="/orders" items={data.orders.items} empty={t('buyerHome.lists.noOrders')}>
            {data.orders.items.map((order) => (
              <li key={order.id} className={rowClass}>
                <Link to={`/orders/${order.id}`} className="min-w-0 flex-1 py-1">
                  <span className="font-medium">{order.order_number}</span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {pickName({ name_bn: order.crop_name_bn, name_en: order.crop_name_en }, lang)}
                  </span>
                </Link>
                <StatusBadge kind="order" value={order.order_status} />
              </li>
            ))}
          </RecentList>
        )}
        {data.demand_requests?.items && (
          <RecentList
            title={t('buyerHome.lists.demand')}
            seeAll="/buyer/demand-requests"
            items={data.demand_requests.items}
            empty={t('buyerHome.lists.noDemand')}
          >
            {data.demand_requests.items.map((request) => (
              <li key={request.id} className={rowClass}>
                <Link to={`/buyer/demand-requests/${request.id}`} className="min-w-0 flex-1 py-1">
                  <span className="font-medium">{pickName({ name_bn: request.crop_name_bn, name_en: request.crop_name_en }, lang)}</span>
                  <span className="block text-sm text-muted-foreground">{t('demand.offerCount', { n: n(request.offer_count) })}</span>
                </Link>
                <StatusBadge kind="demand" value={requestStatus(request)} />
              </li>
            ))}
          </RecentList>
        )}
        {data.payments?.items && (
          <RecentList title={t('buyerHome.lists.payments')} items={data.payments.items} empty={t('buyerHome.lists.noPayments')}>
            {data.payments.items.map((payment) => (
              <li key={payment.id} className={rowClass}>
                <Link to={`/orders/${payment.order_id}`} className="min-w-0 flex-1 py-1">
                  <span className="font-medium">{payment.order_number}</span>
                  <span className="block text-sm">
                    <Money value={payment.amount} size="sm" />
                  </span>
                </Link>
                <StatusBadge kind="payment" value={payment.status} />
              </li>
            ))}
          </RecentList>
        )}
        {data.deliveries?.items && (
          <RecentList title={t('buyerHome.lists.deliveries')} items={data.deliveries.items} empty={t('buyerHome.lists.noDeliveries')}>
            {data.deliveries.items.map((shipment) => (
              <li key={shipment.id} className={rowClass}>
                <Link to={`/orders/${shipment.order_id}`} className="min-w-0 flex-1 py-1 font-medium">
                  {shipment.order_number}
                </Link>
                <StatusBadge kind="shipment" value={shipment.status} />
              </li>
            ))}
          </RecentList>
        )}
      </div>
    </div>
  );
}
