import { useSearchParams } from 'react-router';
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { CardGridSkeleton } from '@/components/common/Skeletons';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useComplaints } from '@/features/complaints/api';
import ComplaintCard from '@/features/complaints/components/ComplaintCard';
import { COMPLAINT_STATUSES } from '@/features/complaints/complaintRules';
import { useUnitFor } from '@/features/listings/unitLookup';
import { ROLES } from '@/lib/constants';
import { useAuthStore } from '@/stores/authStore';

/** The `status` value of the URL when it is a real complaint status, else null (the "All" tab). */
const statusFromParam = (value) => (COMPLAINT_STATUSES.includes(value) ? value : null);

/**
 * /complaints: the problems reported on the user's orders, as buyer or farmer. Tabs filter by one status (kept in the
 * URL as `status=`), the page number is in the URL too.
 */
export default function ComplaintsPage() {
  const { t } = useTranslation();
  const role = useAuthStore((s) => s.user?.role);
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const status = statusFromParam(params.get('status'));
  const complaints = useComplaints({ status, page });
  const unitFor = useUnitFor();

  function onTab(value) {
    const copy = new URLSearchParams(params);
    copy.delete('page');
    if (value === 'all') copy.delete('status');
    else copy.set('status', value);
    setParams(copy);
  }

  let body;
  if (complaints.isPending) {
    body = <CardGridSkeleton count={4} />;
  } else if (complaints.isError) {
    body = <ErrorState error={complaints.error} onRetry={complaints.refetch} />;
  } else if (complaints.data.items.length === 0) {
    body = (
      <EmptyState
        icon={TriangleAlert}
        title={status ? t('complaints.emptyStatus') : t('complaints.empty')}
        description={
          status
            ? t('complaints.emptyStatusHelp')
            : t(`complaints.emptyHelp.${role === ROLES.FARMER ? 'farmer' : 'buyer'}`)
        }
      />
    );
  } else {
    body = (
      <ul className="grid gap-4 lg:grid-cols-2">
        {complaints.data.items.map((complaint) => (
          <ComplaintCard key={complaint.id} complaint={complaint} unit={unitFor(complaint)} />
        ))}
      </ul>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t('complaints.title')} subtitle={t('complaints.subtitle')} />
      <Tabs value={status ?? 'all'} onValueChange={onTab}>
        <div className="overflow-x-auto pb-1">
          <TabsList className="h-auto w-max">
            {['all', ...COMPLAINT_STATUSES].map((key) => (
              <TabsTrigger key={key} value={key} className="min-h-11 px-3">
                {t(`complaints.tabs.${key}`)}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </Tabs>
      {body}
      {complaints.data && <Pagination pagination={complaints.data.pagination} />}
    </div>
  );
}
