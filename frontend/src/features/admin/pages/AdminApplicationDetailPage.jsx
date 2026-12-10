import { useState } from 'react';
import { useParams } from 'react-router';
import { Check, MessageSquareWarning, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import LoadingButton from '@/components/common/LoadingButton';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import ReasonDialog from '@/components/common/ReasonDialog';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  useAdminApplication,
  useApproveApplication,
  useRejectApplication,
  useRequestCorrection,
} from '@/features/admin/api';
import ApplicationDetails from '@/features/admin/components/ApplicationDetails';
import ApplicationDocuments from '@/features/admin/components/ApplicationDocuments';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { isApiError } from '@/lib/errors';

/** The three decisions. Only a pending application can be decided; the buttons are disabled while one is being sent. */
function DecisionButtons({ pending, onApprove, onReject, onCorrect, className }) {
  const { t } = useTranslation();
  return (
    <div className={className}>
      <LoadingButton className="h-11" pending={pending === 'approve'} disabled={Boolean(pending)} onClick={onApprove}>
        <Check className="size-5" aria-hidden="true" />
        {t('admin.applications.approve')}
      </LoadingButton>
      <LoadingButton variant="outline" className="h-11" disabled={Boolean(pending)} onClick={onCorrect}>
        <MessageSquareWarning className="size-5" aria-hidden="true" />
        {t('admin.applications.requestCorrection')}
      </LoadingButton>
      <LoadingButton variant="destructive" className="h-11" disabled={Boolean(pending)} onClick={onReject}>
        <X className="size-5" aria-hidden="true" />
        {t('admin.applications.reject')}
      </LoadingButton>
    </div>
  );
}

/** /admin/applications/:id: details, documents and the decision panel (sticky bar on mobile, side panel on desktop). */
export default function AdminApplicationDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const errorMessage = useErrorMessage();
  const application = useAdminApplication(id);
  const approve = useApproveApplication();
  const reject = useRejectApplication();
  const correct = useRequestCorrection();
  const [dialog, setDialog] = useState(null); // 'approve' | 'reject' | 'correct'

  if (application.isPending) return <PageSkeleton />;
  if (application.isError) {
    return isApiError(application.error) && application.error.status === 404 ? (
      <NotFoundState />
    ) : (
      <ErrorState error={application.error} onRetry={application.refetch} />
    );
  }

  const data = application.data;
  const isPending = data.status === 'pending';
  const busy = approve.isPending ? 'approve' : reject.isPending || correct.isPending ? 'other' : null;

  function decide(mutation, message, reason) {
    mutation.mutate(
      { id, reason },
      {
        onSuccess: () => {
          setDialog(null);
          toast.success(t(message));
        },
        onError: (err) => {
          setDialog(null);
          toast.error(errorMessage(err));
        },
      },
    );
  }

  const buttons = {
    pending: busy,
    onApprove: () => setDialog('approve'),
    onReject: () => setDialog('reject'),
    onCorrect: () => setDialog('correct'),
  };

  return (
    <div className="space-y-6 pb-28 lg:pb-0">
      <PageHeader
        title={data.applicant_name}
        subtitle={t(`applications.kind.${data.kind}`)}
        backTo="/admin/applications"
        badge={<StatusBadge kind="application" value={data.status} />}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          <Card>
            <CardContent>
              <ApplicationDetails application={data} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t('admin.applications.documents')}</CardTitle>
            </CardHeader>
            <CardContent>
              <ApplicationDocuments applicationId={id} documents={data.documents} />
            </CardContent>
          </Card>
        </div>

        <aside className="lg:self-start">
          <Card>
            <CardHeader>
              <CardTitle>{t('admin.applications.decision')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {t('admin.applications.submittedOn')}: <DateTime value={data.submitted_at} />
              </p>
              {isPending ? (
                <>
                  <p className="text-sm">{t('admin.applications.decisionHelp')}</p>
                  <DecisionButtons {...buttons} className="hidden flex-col gap-2 lg:flex" />
                </>
              ) : (
                <>
                  <p className="text-sm">{t('admin.applications.decided')}</p>
                  {data.decided_at && (
                    <p className="text-sm text-muted-foreground">
                      {t('applications.decidedAt')}: <DateTime value={data.decided_at} />
                    </p>
                  )}
                  {data.decision_reason && (
                    <p className="break-words text-sm">
                      <span className="font-medium">{t('applications.reason')}: </span>
                      {data.decision_reason}
                    </p>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>

      {isPending && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-card p-3 lg:hidden">
          <DecisionButtons {...buttons} className="mx-auto flex max-w-2xl flex-col gap-2 sm:flex-row sm:[&>*]:flex-1" />
        </div>
      )}

      <ConfirmDialog
        open={dialog === 'approve'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('admin.applications.approveTitle')}
        description={t(`admin.applications.approveText.${data.kind}`)}
        confirmText={t('admin.applications.approve')}
        pending={approve.isPending}
        onConfirm={() => decide(approve, 'admin.applications.approved')}
      />
      <ReasonDialog
        open={dialog === 'reject'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('admin.applications.rejectTitle')}
        description={t('admin.applications.rejectText')}
        confirmText={t('admin.applications.reject')}
        pending={reject.isPending}
        onConfirm={(reason) => decide(reject, 'admin.applications.rejected', reason)}
      />
      <ReasonDialog
        open={dialog === 'correct'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('admin.applications.correctionTitle')}
        description={t('admin.applications.correctionText')}
        confirmText={t('admin.applications.requestCorrection')}
        pending={correct.isPending}
        onConfirm={(reason) => decide(correct, 'admin.applications.correctionSent', reason)}
      />
    </div>
  );
}
