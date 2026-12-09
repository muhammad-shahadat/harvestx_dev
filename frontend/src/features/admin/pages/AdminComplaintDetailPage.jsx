import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Gavel } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import KeyValueList from '@/components/common/KeyValueList';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import Quantity from '@/components/common/Quantity';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import ResolveComplaintDialog from '@/features/admin/components/money/ResolveComplaintDialog';
import { useAccess } from '@/features/auth/useAccess';
import { useComplaint } from '@/features/complaints/api';
import ComplaintReplyForm from '@/features/complaints/components/ComplaintReplyForm';
import ComplaintResolutionCard from '@/features/complaints/components/ComplaintResolutionCard';
import ComplaintThread from '@/features/complaints/components/ComplaintThread';
import EvidenceList from '@/features/complaints/components/EvidenceList';
import { evidenceOf } from '@/features/complaints/complaintRules';
import { PERMISSIONS } from '@/lib/constants';
import { isApiError } from '@/lib/errors';

/**
 * /admin/complaints/:id: both sides of one complaint (what the buyer reported with its photos, the replies of buyer and
 * farmer, photos opened on click), the staff reply box, and the decision. Resolving asks for the outcome, an amount where
 * it applies, and the reason.
 */
export default function AdminComplaintDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const { can } = useAccess();
  const query = useComplaint(id);
  const [resolving, setResolving] = useState(false);

  if (query.isPending) return <PageSkeleton />;
  if (query.isError) {
    return isApiError(query.error) && query.error.status === 404 ? (
      <NotFoundState />
    ) : (
      <ErrorState error={query.error} onRetry={query.refetch} />
    );
  }

  const complaint = query.data;
  const open = complaint.status !== 'resolved';
  const canAct = can(PERMISSIONS.REFUNDS);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t(`complaints.types.${complaint.type}`, { defaultValue: complaint.type })}
        subtitle={
          <span>
            {t('complaints.detail.forOrder')}{' '}
            <Link to={`/admin/orders/${complaint.order_id}`} className="text-primary underline-offset-4 hover:underline">
              {complaint.order_number}
            </Link>
          </span>
        }
        backTo="/admin/complaints"
        badge={<StatusBadge kind="complaint" value={complaint.status} />}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <ComplaintResolutionCard complaint={complaint} />
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t('adminMoney.complaints.buyerSide')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="whitespace-pre-wrap break-words">{complaint.description}</p>
              <KeyValueList
                items={[
                  { label: t('adminMoney.orders.buyer'), value: complaint.buyer_name },
                  { label: t('adminMoney.orders.farmer'), value: complaint.farmer_name },
                  { label: t('complaints.card.affected'), value: <Quantity value={complaint.affected_quantity} unit={complaint.unit_code} /> },
                  { label: t('complaints.detail.raisedOn'), value: <DateTime value={complaint.created_at} /> },
                ]}
              />
              <EvidenceList complaintId={complaint.id} items={evidenceOf(complaint.evidence)} />
            </CardContent>
          </Card>
          <ComplaintThread complaint={complaint} />
          {open && canAct && <ComplaintReplyForm complaintId={complaint.id} role="admin" />}
        </div>
        <aside className="lg:self-start">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t('adminMoney.complaints.decide')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {open && canAct ? (
                <>
                  <p className="text-sm text-muted-foreground">{t('adminMoney.complaints.decideHelp')}</p>
                  <Button className="h-11 w-full" onClick={() => setResolving(true)}>
                    <Gavel className="size-5" aria-hidden="true" />
                    {t('adminMoney.complaints.resolve')}
                  </Button>
                </>
              ) : (
                <p className="text-sm">{t('adminMoney.complaints.closed')}</p>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
      {resolving && (
        <ResolveComplaintDialog
          open
          onOpenChange={(next) => !next && setResolving(false)}
          complaint={complaint}
          onResolved={() => toast.success(t('adminMoney.complaints.resolved'))}
        />
      )}
    </div>
  );
}
