import { Link } from 'react-router';
import { Boxes, ClipboardList, PackageSearch, TriangleAlert, Warehouse } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatCard from '@/components/common/StatCard';
import StatusBadge from '@/components/common/StatusBadge';
import { StatusChart, RecentList, rowClass } from '@/features/dashboards/components/DashboardParts';
import NotificationItem from '@/features/notifications/NotificationItem';
import { useOpenNotification } from '@/features/notifications/useOpenNotification';
import { useLogisticsDashboard } from '@/features/logistics/api';
import { CropQuantity, Place } from '@/features/logistics/components/LogisticsParts';
import { logisticsCards, runRows, shipmentRows } from '@/features/logistics/logisticsDashboard';
import { useLang } from '@/hooks/useLang';
import { formatDate, toLocaleDigits } from '@/lib/format';

const ICONS = {
  awaiting_delivery_plan: ClipboardList,
  awaiting_assignment: Boxes,
  delivery_exceptions: TriangleAlert,
  pickups: PackageSearch,
  threshold_notices: Warehouse,
};

/** A short list of orders (plan or assignment queue), each a link to its tab. */
function OrderList({ title, section, to, empty }) {
  return (
    <RecentList title={title} seeAll={to} items={section?.items ?? []} empty={empty}>
      {(section?.items ?? []).map((order) => (
        <li key={order.id} className={rowClass}>
          <Link
            to={to}
            className="min-w-0 space-y-1 rounded-md focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="block font-medium">{order.order_number}</span>
            <CropQuantity row={order} className="block text-sm text-muted-foreground" />
          </Link>
          <span className="text-sm text-muted-foreground">
            <Place place={order.origin} />
          </span>
        </li>
      ))}
    </RecentList>
  );
}

/** A short list of shipments (pickups waiting, exceptions), each a link to the shipment. */
function ShipmentList({ title, section, to, empty }) {
  const lang = useLang();
  return (
    <RecentList title={title} seeAll={to} items={section?.items ?? []} empty={empty}>
      {(section?.items ?? []).map((shipment) => (
        <li key={shipment.id} className={rowClass}>
          <Link
            to={`/logistics/shipments/${shipment.id}`}
            className="min-w-0 space-y-1 rounded-md focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="block font-medium">{shipment.order_number}</span>
            {shipment.run_date && (
              <span className="block text-sm text-muted-foreground">
                {formatDate(shipment.run_date, lang)}
              </span>
            )}
          </Link>
          <StatusBadge kind="shipment" value={shipment.status} />
        </li>
      ))}
    </RecentList>
  );
}

/**
 * /logistics: a card for each queue the payload supports, charts of runs and shipments by status, and short lists of what
 * needs doing next. The numbers are counts by status; there is no "runs today" because the payload has no dates to count by.
 * The page refetches every 60 seconds (the hook does).
 */
export default function LogisticsHomePage() {
  const { t } = useTranslation();
  const lang = useLang();
  const dashboard = useLogisticsDashboard();
  const openNotification = useOpenNotification();

  if (dashboard.isPending) return <PageSkeleton />;
  if (dashboard.isError) return <ErrorState error={dashboard.error} onRetry={dashboard.refetch} />;

  const data = dashboard.data;
  const n = (value) => toLocaleDigits(value ?? 0, lang);
  const notices = data.threshold_notices?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader title={t('logistics.home.title')} subtitle={t('logistics.home.subtitle')} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        {logisticsCards(data).map((card) => (
          <StatCard
            key={card.key}
            label={t(`logistics.home.cards.${card.key}`)}
            value={n(card.count)}
            icon={ICONS[card.key]}
            to={card.to}
          />
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <StatusChart
          title={t('logistics.home.charts.runs')}
          kind="run"
          rows={runRows(data)}
          valueKey="count"
          format={(row, value) => n(value)}
        />
        <StatusChart
          title={t('logistics.home.charts.shipments')}
          kind="shipment"
          rows={shipmentRows(data)}
          valueKey="count"
          format={(row, value) => n(value)}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <OrderList
          title={t('logistics.home.lists.plan')}
          section={data.awaiting_delivery_plan}
          to="/logistics/orders?stage=awaiting_plan"
          empty={t('logistics.home.empty.plan')}
        />
        <OrderList
          title={t('logistics.home.lists.assignment')}
          section={data.awaiting_assignment}
          to="/logistics/orders?stage=awaiting_assignment"
          empty={t('logistics.home.empty.assignment')}
        />
        <ShipmentList
          title={t('logistics.home.lists.exceptions')}
          section={data.delivery_exceptions}
          to="/logistics/shipments?status=delivery_exception"
          empty={t('logistics.home.empty.exceptions')}
        />
        <ShipmentList
          title={t('logistics.home.lists.pickups')}
          section={data.pickups}
          to="/logistics/shipments?status=scheduled"
          empty={t('logistics.home.empty.pickups')}
        />
      </div>

      <RecentList
        title={t('logistics.home.lists.notices')}
        seeAll="/logistics/pools?status=reached"
        items={notices}
        empty={t('logistics.home.empty.notices')}
      >
        {notices.map((notice) => (
          <NotificationItem key={notice.id} notification={notice} onOpen={openNotification} />
        ))}
      </RecentList>
    </div>
  );
}
