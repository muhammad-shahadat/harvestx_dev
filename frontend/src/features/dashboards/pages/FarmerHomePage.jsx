import { Link } from 'react-router';
import { Bar, BarChart, XAxis, YAxis } from 'recharts';
import { ClipboardList, MessageCircle, Package, Sprout, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ChartCard from '@/components/common/ChartCard';
import ErrorState from '@/components/common/ErrorState';
import Money from '@/components/common/Money';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatCard from '@/components/common/StatCard';
import StatusBadge from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { useFarmerDashboard } from '@/features/dashboards/api';
import { countRows, farmerCards, payoutRows, totalCount } from '@/features/dashboards/farmerDashboard';
import { formatMoney, pickName, toLocaleDigits } from '@/lib/format';
import { useLang } from '@/hooks/useLang';
import { useAuthStore } from '@/stores/authStore';

function RecentList({ title, seeAll, items, empty, children }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="text-lg">{title}</CardTitle>
        {seeAll && (
          <Button asChild variant="link" className="h-11">
            <Link to={seeAll}>{t('common.seeAll')}</Link>
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{empty}</p>
        ) : (
          <ul className="divide-y">{children}</ul>
        )}
      </CardContent>
    </Card>
  );
}

const rowClass = 'flex min-h-11 flex-wrap items-center justify-between gap-2 py-2';

/** Bar chart of `{ status, value }` rows with the status labels from `status.<kind>.<value>`. */
function StatusChart({ title, kind, rows, valueKey, format, loading }) {
  const { t } = useTranslation();
  const label = (status) => t(`status.${kind}.${status}`, { defaultValue: status });
  const data = rows.map((row) => ({ ...row, name: label(row.status) }));
  return (
    <ChartCard
      title={title}
      isLoading={loading}
      isEmpty={rows.length === 0}
      config={{ [valueKey]: { label: title, color: 'var(--chart-1)' } }}
    >
      <BarChart data={data} layout="vertical" margin={{ left: 8 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="name" width={96} tickLine={false} axisLine={false} />
        <ChartTooltip content={<ChartTooltipContent formatter={(value, name, item) => format(item.payload, value)} />} />
        <Bar dataKey={valueKey} fill={`var(--color-${valueKey})`} radius={4} />
      </BarChart>
    </ChartCard>
  );
}

/** /farmer: counts, charts and the newest items. Only the sections the payload has are drawn. */
export default function FarmerHomePage() {
  const { t } = useTranslation();
  const lang = useLang();
  const user = useAuthStore((s) => s.user);
  const dashboard = useFarmerDashboard();

  if (dashboard.isPending) return <PageSkeleton />;
  if (dashboard.isError) return <ErrorState error={dashboard.error} onRetry={dashboard.refetch} />;

  const data = dashboard.data;
  const cards = farmerCards(data);
  const n = (value) => toLocaleDigits(value ?? 0, lang);
  const payoutTotals = data.payouts?.totals ?? [];

  const cardProps = {
    requested: { label: t('farmerHome.cards.requested'), value: n(data.orders?.counts?.requested), icon: Package, to: '/orders?status=requested' },
    live: { label: t('farmerHome.cards.live'), value: n(data.listings?.counts?.live), icon: Sprout, to: '/farmer/listings' },
    unread: { label: t('farmerHome.cards.unread'), value: n(data.inquiries?.unread_count), icon: MessageCircle, to: '/chats' },
    payouts: {
      label: t('farmerHome.cards.payouts'),
      value: payoutTotals.length === 0 ? n(0) : null,
      icon: Wallet,
      to: '/farmer/payouts',
    },
    offers: { label: t('farmerHome.cards.offers'), value: n(totalCount(data.demand_offers?.counts)), icon: ClipboardList },
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t('home.welcome', { name: user?.full_name ?? '' })} subtitle={t('farmerHome.subtitle')} />

      {cards.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((key) =>
            key === 'payouts' ? (
              <PayoutCard key={key} totals={payoutTotals} {...cardProps.payouts} />
            ) : (
              <StatCard key={key} {...cardProps[key]} />
            ),
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {data.orders?.counts && (
          <StatusChart
            title={t('farmerHome.charts.orders')}
            kind="order"
            rows={countRows(data.orders.counts)}
            valueKey="count"
            format={(row, value) => n(value)}
          />
        )}
        {data.listings?.counts && (
          <StatusChart
            title={t('farmerHome.charts.listings')}
            kind="listing"
            rows={countRows(data.listings.counts)}
            valueKey="count"
            format={(row, value) => n(value)}
          />
        )}
        {Array.isArray(data.payouts?.totals) && (
          <StatusChart
            title={t('farmerHome.charts.payouts')}
            kind="payout"
            rows={payoutRows(data.payouts.totals)}
            valueKey="amount"
            format={(row) => formatMoney(row.text, lang)}
          />
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {data.orders?.items && (
          <RecentList
            title={t('farmerHome.lists.orders')}
            seeAll="/orders"
            items={data.orders.items}
            empty={t('farmerHome.lists.noOrders')}
          >
            {data.orders.items.map((order) => (
              <li key={order.id} className={rowClass}>
                <Link to={`/orders/${order.id}`} className="min-w-0 flex-1 py-1">
                  <span className="font-medium">{order.order_number}</span>
                  <span className="block truncate text-sm text-muted-foreground">{pickName({ name_bn: order.crop_name_bn, name_en: order.crop_name_en }, lang)}</span>
                </Link>
                <StatusBadge kind="order" value={order.order_status} />
              </li>
            ))}
          </RecentList>
        )}
        {data.listings?.items && (
          <RecentList
            title={t('farmerHome.lists.listings')}
            seeAll="/farmer/listings"
            items={data.listings.items}
            empty={t('farmerHome.lists.noListings')}
          >
            {data.listings.items.map((listing) => (
              <li key={listing.id} className={rowClass}>
                <Link to={`/farmer/listings/${listing.id}`} className="min-w-0 flex-1 py-1 font-medium">
                  {pickName({ name_bn: listing.crop_name_bn, name_en: listing.crop_name_en }, lang)}
                </Link>
                <StatusBadge kind="listing" value={listing.status} />
              </li>
            ))}
          </RecentList>
        )}
        {data.payouts?.items && (
          <RecentList
            title={t('farmerHome.lists.payouts')}
            seeAll="/farmer/payouts"
            items={data.payouts.items}
            empty={t('farmerHome.lists.noPayouts')}
          >
            {data.payouts.items.map((payout) => (
              <li key={payout.id} className={rowClass}>
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{payout.order_number}</span>
                  <span className="block text-sm"><Money value={payout.amount} size="sm" /></span>
                </span>
                <StatusBadge kind="payout" value={payout.status} />
              </li>
            ))}
          </RecentList>
        )}
        {data.demand_offers?.items && (
          <RecentList
            title={t('farmerHome.lists.offers')}
            items={data.demand_offers.items}
            empty={t('farmerHome.lists.noOffers')}
          >
            {data.demand_offers.items.map((offer) => (
              <li key={offer.id} className={rowClass}>
                <span className="min-w-0 flex-1 truncate font-medium">
                  {pickName({ name_bn: offer.demand_request?.crop_name_bn, name_en: offer.demand_request?.crop_name_en }, lang)}
                </span>
                <StatusBadge kind="offer" value={offer.status} />
              </li>
            ))}
          </RecentList>
        )}
      </div>
    </div>
  );
}

/** Payout amounts by status as one card: the server's strings, one line each. */
function PayoutCard({ label, icon: Icon, to, totals, value }) {
  const { t } = useTranslation();
  return (
    <StatCard
      label={label}
      to={to}
      icon={Icon}
      value={
        value ?? (
          <span className="block space-y-0.5 text-base font-medium">
            {totals.map((row) => (
              <span key={row.status} className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-normal text-muted-foreground">{t(`status.payout.${row.status}`, { defaultValue: row.status })}</span>
                <Money value={row.total_amount} size="md" />
              </span>
            ))}
          </span>
        )
      }
    />
  );
}
