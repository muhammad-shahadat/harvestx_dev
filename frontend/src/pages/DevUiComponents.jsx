import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Wallet, Sprout } from 'lucide-react';
import { Bar, BarChart, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import PageHeader from '@/components/common/PageHeader';
import Money from '@/components/common/Money';
import Quantity from '@/components/common/Quantity';
import PricePerUnit from '@/components/common/PricePerUnit';
import RetailPrice from '@/components/common/RetailPrice';
import DateTime from '@/components/common/DateTime';
import RelativeTime from '@/components/common/RelativeTime';
import StatusBadge from '@/components/common/StatusBadge';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import { PageSkeleton, CardGridSkeleton, TableSkeleton, StatCardSkeleton } from '@/components/common/Skeletons';
import LoadingButton from '@/components/common/LoadingButton';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import ReasonDialog from '@/components/common/ReasonDialog';
import Pagination from '@/components/common/Pagination';
import DataTable from '@/components/common/DataTable';
import FilterBar from '@/components/common/FilterBar';
import Timeline from '@/components/common/Timeline';
import KeyValueList from '@/components/common/KeyValueList';
import StatCard from '@/components/common/StatCard';
import ChartCard from '@/components/common/ChartCard';
import LocationPicker from '@/components/common/LocationPicker';
import CropPicker from '@/components/common/CropPicker';
import UnitSelect from '@/components/common/UnitSelect';
import LanguageSwitch from '@/components/common/LanguageSwitch';
import SuspendedBanner from '@/components/common/SuspendedBanner';
import ForbiddenState from '@/components/common/ForbiddenState';
import NotFoundState from '@/components/common/NotFoundState';

const THREE_HOURS_AGO = new Date(Date.now() - 3 * 3600_000).toISOString();
const UNIT = { name_bn: 'কেজি', name_en: 'kg' };
const ROWS = [
  { id: '1', number: 'HX-1001', status: 'requested', total: '1250.50' },
  { id: '2', number: 'HX-1002', status: 'completed', total: '830.00' },
];
const CHART = [
  { month: 'a', value: 12 },
  { month: 'b', value: 19 },
  { month: 'c', value: 8 },
];

function Section({ title, children }) {
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** Every shared component with sample data. Rendered inside the app router (/dev/ui). */
export default function DevUiComponents() {
  const { t } = useTranslation();
  const [confirm, setConfirm] = useState(false);
  const [reason, setReason] = useState(false);
  const [location, setLocation] = useState({ district_id: '', upazila_id: '' });
  const [crop, setCrop] = useState('');
  const [unit, setUnit] = useState('');

  const columns = [
    { accessorKey: 'number', header: t('dev.orderNumber') },
    { id: 'status', header: t('dev.status'), cell: ({ row }) => <StatusBadge kind="order" value={row.original.status} /> },
    {
      accessorKey: 'total',
      header: t('common.total'),
      meta: { align: 'right' },
      cell: ({ row }) => <Money value={row.original.total} />,
    },
  ];

  return (
    <>
      <Section title={t('dev.sharedComponents')}>
        <PageHeader
          title={t('dev.pageTitle')}
          subtitle={t('dev.secondary')}
          backTo="/"
          badge={<StatusBadge kind="order" value="confirmed" />}
          actions={<Button className="h-11">{t('dev.primary')}</Button>}
        />
        <Card>
          <CardContent className="space-y-3 pt-6">
            <p>
              <Money value="1250.5" size="lg" /> · <Quantity value="120" unit={UNIT} /> ·{' '}
              <PricePerUnit value="45" unit={UNIT} />
            </p>
            <RetailPrice value="52" unit={UNIT} market={{ name_bn: 'কারওয়ান বাজার', name_en: 'Karwan Bazar' }} date="2026-12-01" />
            <p className="text-sm">
              <DateTime value="2026-12-01T06:30:00Z" /> · <RelativeTime value={THREE_HOURS_AGO} />
            </p>
            <KeyValueList
              items={[
                { label: t('dev.orderNumber'), value: 'HX-1001' },
                { label: t('common.total'), value: <Money value="1250.50" /> },
              ]}
            />
          </CardContent>
        </Card>
      </Section>

      <Section title={t('dev.states')}>
        <div className="grid gap-4 md:grid-cols-2">
          <Card><EmptyState icon={Sprout} title={t('common.empty')} description={t('dev.secondary')} action={<Button className="h-11" variant="outline">{t('common.retry')}</Button>} /></Card>
          <Card><ErrorState error={null} onRetry={() => {}} /></Card>
          <Card><ForbiddenState /></Card>
          <Card><NotFoundState /></Card>
        </div>
        <SuspendedBanner />
      </Section>

      <Section title={t('dev.skeletons')}>
        <PageSkeleton />
        <CardGridSkeleton count={3} />
        <TableSkeleton rows={3} />
        <StatCardSkeleton />
      </Section>

      <Section title={t('dev.dialogs')}>
        <div className="flex flex-wrap gap-3">
          <LoadingButton className="h-11" pending>{t('common.save')}</LoadingButton>
          <Button className="h-11" variant="outline" onClick={() => setConfirm(true)}>{t('dev.openConfirm')}</Button>
          <Button className="h-11" variant="destructive" onClick={() => setReason(true)}>{t('dev.openReason')}</Button>
          <LanguageSwitch />
        </div>
        <ConfirmDialog open={confirm} onOpenChange={setConfirm} title={t('dev.confirmTitle')} description={t('dev.confirmBody')} onConfirm={() => setConfirm(false)} />
        <ReasonDialog open={reason} onOpenChange={setReason} title={t('dev.reasonTitle')} description={t('dev.confirmBody')} onConfirm={() => setReason(false)} />
      </Section>

      <Section title={t('dev.table')}>
        <DataTable
          columns={columns}
          data={ROWS}
          getRowId={(row) => row.id}
          filters={<FilterBar selects={[{ param: 'status', label: t('dev.status'), options: [{ value: 'requested', label: t('status.order.requested') }, { value: 'completed', label: t('status.order.completed') }] }]} />}
        />
        <Pagination pagination={{ page: 1, limit: 20, total: 45, total_pages: 3 }} />
      </Section>

      <Section title={t('dev.timeline')}>
        <Timeline
          items={[
            { id: 'b', title: t('status.order.confirmed'), at: '2026-12-02T09:00:00Z' },
            { id: 'a', title: t('status.order.requested'), at: '2026-12-01T06:30:00Z' },
          ]}
        />
      </Section>

      <Section title={t('dev.dashboard')}>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard label={t('nav.orders')} value="12" icon={Sprout} to="/" />
          <StatCard label={t('nav.payouts')} value="৳5,000.00" icon={Wallet} />
        </div>
        <ChartCard title={t('dev.chart')} config={{ value: { label: t('dev.chart'), color: 'var(--chart-1)' } }}>
          <BarChart data={CHART}>
            <XAxis dataKey="month" />
            <YAxis />
            <Bar dataKey="value" fill="var(--color-value)" radius={4} />
          </BarChart>
        </ChartCard>
        <ChartCard title={t('dev.chart')} config={{}} isEmpty />
      </Section>

      <Section title={t('dev.pickers')}>
        <Card>
          <CardContent className="max-w-2xl space-y-4 pt-6">
            <LocationPicker value={location} onChange={setLocation} />
            <CropPicker value={crop} onChange={setCrop} />
            <UnitSelect value={unit} onChange={setUnit} />
          </CardContent>
        </Card>
      </Section>
    </>
  );
}
