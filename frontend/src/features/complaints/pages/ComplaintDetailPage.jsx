import { Link, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import KeyValueList from '@/components/common/KeyValueList';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import Quantity from '@/components/common/Quantity';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useComplaint } from '@/features/complaints/api';
import ComplaintReplyForm from '@/features/complaints/components/ComplaintReplyForm';
import ComplaintResolutionCard from '@/features/complaints/components/ComplaintResolutionCard';
import ComplaintThread from '@/features/complaints/components/ComplaintThread';
import EvidenceList from '@/features/complaints/components/EvidenceList';
import { evidenceOf } from '@/features/complaints/complaintRules';
import { useUnitFor } from '@/features/listings/unitLookup';
import { isApiError } from '@/lib/errors';

/**
 * /complaints/:id: one complaint for the buyer who raised it or the farmer it is about. What was reported, the photos
 * (opened on click), the replies, the reply box while it is open, and the decision once it is resolved.
 */
export default function ComplaintDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const unitFor = useUnitFor();
  const query = useComplaint(id);

  if (query.isPending) return <PageSkeleton />;
  if (query.isError) {
    if (isApiError(query.error) && query.error.status === 404) return <NotFoundState />;
    return <ErrorState error={query.error} onRetry={query.refetch} />;
  }

  const complaint = query.data;
  const open = complaint.status !== 'resolved';

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title={t(`complaints.types.${complaint.type}`)}
        subtitle={
          <span>
            {t('complaints.detail.forOrder')}{' '}
            <Link to={`/orders/${complaint.order_id}`} className="text-primary underline-offset-4 hover:underline">
              {complaint.order_number}
            </Link>
          </span>
        }
        backTo="/complaints"
        badge={<StatusBadge kind="complaint" value={complaint.status} />}
      />

      <ComplaintResolutionCard complaint={complaint} />

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t('complaints.detail.reported')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="whitespace-pre-wrap break-words">{complaint.description}</p>
          <KeyValueList
            items={[
              {
                label: t('complaints.card.affected'),
                value: <Quantity value={complaint.affected_quantity} unit={unitFor(complaint)} />,
              },
              { label: t('complaints.detail.raisedOn'), value: <DateTime value={complaint.created_at} /> },
              { label: t('complaints.detail.yourRole'), value: t(`complaints.card.role.${complaint.my_role}`) },
            ]}
          />
          <EvidenceList complaintId={complaint.id} items={evidenceOf(complaint.evidence)} />
        </CardContent>
      </Card>

      <ComplaintThread complaint={complaint} />
      {open && <ComplaintReplyForm complaintId={complaint.id} role={complaint.my_role} />}
    </div>
  );
}
