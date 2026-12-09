import { Banknote, ClipboardCheck, FileCheck, Flag, ImageOff, RefreshCcw, Scale, ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatCard from '@/components/common/StatCard';
import EmptyState from '@/components/common/EmptyState';
import { StatusChart } from '@/features/dashboards/components/DashboardParts';
import { useAdminDashboard } from '@/features/dashboards/api';
import { adminCards, poolRows, queueRows } from '@/features/dashboards/adminDashboard';
import { useLang } from '@/hooks/useLang';
import { toLocaleDigits } from '@/lib/format';

const ICONS = {
  pending_approvals: FileCheck,
  flagged_images: ImageOff,
  reports: Flag,
  open_complaints: ShieldAlert,
  payment_discrepancies: Scale,
  refunds: RefreshCcw,
  payouts: Banknote,
};

/** /admin: a card per queue the admin may open, a chart of queue sizes, and aggregation pools by status. */
export default function AdminHomePage() {
  const { t } = useTranslation();
  const lang = useLang();
  const dashboard = useAdminDashboard();

  if (dashboard.isPending) return <PageSkeleton />;
  if (dashboard.isError) return <ErrorState error={dashboard.error} onRetry={dashboard.refetch} />;

  const data = dashboard.data;
  const cards = adminCards(data);
  const queues = queueRows(data);
  const pools = poolRows(data);
  const n = (value) => toLocaleDigits(value ?? 0, lang);

  return (
    <div className="space-y-6">
      <PageHeader title={t('adminHome.title')} subtitle={t('adminHome.subtitle')} />

      {cards.length === 0 ? (
        <EmptyState icon={ClipboardCheck} title={t('adminHome.emptyTitle')} description={t('adminHome.emptyText')} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {cards.map((card) => (
              <StatCard
                key={card.key}
                label={t(`adminHome.cards.${card.key}`)}
                value={n(card.count)}
                icon={ICONS[card.key]}
                to={card.to}
              />
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <StatusChart
              title={t('adminHome.charts.queues')}
              kind="adminQueue"
              rows={queues}
              valueKey="count"
              format={(row, value) => n(value)}
            />
            {data.aggregation_progress && (
              <StatusChart
                title={t('adminHome.charts.pools')}
                kind="pool"
                rows={pools}
                valueKey="count"
                format={(row, value) => n(value)}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}
