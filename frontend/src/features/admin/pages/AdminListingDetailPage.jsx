import { useState } from 'react';
import { useParams } from 'react-router';
import { Check, MessageSquareWarning, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import KeyValueList from '@/components/common/KeyValueList';
import LoadingButton from '@/components/common/LoadingButton';
import Money from '@/components/common/Money';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import Quantity from '@/components/common/Quantity';
import ReasonDialog from '@/components/common/ReasonDialog';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAdminListing, useRemoveListing, useRevisionDecision } from '@/features/admin/api';
import PhotoChecks from '@/features/admin/components/PhotoChecks';
import RevisionCompare from '@/features/admin/components/RevisionCompare';
import { listingActions } from '@/features/admin/moderation';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useUnitFor } from '@/features/listings/unitLookup';
import { useLang } from '@/hooks/useLang';
import { isApiError } from '@/lib/errors';
import { pickName } from '@/lib/format';

/** The three decisions on the waiting version. All are disabled while one is being sent. */
function DecisionButtons({ busy, approveBlocked, onApprove, onChanges, onReject, className }) {
  const { t } = useTranslation();
  return (
    <div className={className}>
      <LoadingButton className="h-11" pending={busy === 'approve'} disabled={busy !== null || approveBlocked} onClick={onApprove}>
        <Check className="size-5" aria-hidden="true" />
        {t('admin.listings.approve')}
      </LoadingButton>
      <LoadingButton variant="outline" className="h-11" disabled={busy !== null} onClick={onChanges}>
        <MessageSquareWarning className="size-5" aria-hidden="true" />
        {t('admin.listings.requestChanges')}
      </LoadingButton>
      <LoadingButton variant="destructive" className="h-11" disabled={busy !== null} onClick={onReject}>
        <X className="size-5" aria-hidden="true" />
        {t('admin.listings.reject')}
      </LoadingButton>
    </div>
  );
}

/** /admin/listings/:id: live and waiting versions side by side, the photos with their automatic checks, and the decisions. */
export default function AdminListingDetailPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const { id } = useParams();
  const errorMessage = useErrorMessage();
  const unitFor = useUnitFor();
  const listing = useAdminListing(id);
  const decide = useRevisionDecision();
  const remove = useRemoveListing();
  const [dialog, setDialog] = useState(null); // 'reject' | 'request-changes' | 'remove'

  if (listing.isPending) return <PageSkeleton />;
  if (listing.isError) {
    return isApiError(listing.error) && listing.error.status === 404 ? (
      <NotFoundState />
    ) : (
      <ErrorState error={listing.error} onRetry={listing.refetch} />
    );
  }

  const data = listing.data;
  const { pending, canDecide, approveBlocked, canRemove } = listingActions(data);
  const shown = pending ?? data.live_revision ?? data.latest_revision;
  const busy = decide.isPending ? (decide.variables?.action === 'approve' ? 'approve' : 'other') : null;
  const title = shown ? pickName({ name_bn: shown.crop_name_bn, name_en: shown.crop_name_en }, lang) : t('admin.listings.title');
  const unit = unitFor(data);

  function send(action, reason) {
    decide.mutate(
      { id: pending.id, action, reason },
      {
        onSuccess: () => {
          setDialog(null);
          toast.success(t(`admin.listings.done.${action}`));
        },
        onError: (err) => {
          setDialog(null);
          toast.error(errorMessage(err));
        },
      },
    );
  }

  function removeListing(reason) {
    remove.mutate(
      { id, reason },
      {
        onSuccess: () => {
          setDialog(null);
          toast.success(t('admin.listings.done.remove'));
        },
        onError: (err) => {
          setDialog(null);
          toast.error(errorMessage(err));
        },
      },
    );
  }

  const buttons = {
    busy,
    approveBlocked,
    onApprove: () => send('approve'),
    onChanges: () => setDialog('request-changes'),
    onReject: () => setDialog('reject'),
  };

  return (
    <div className="space-y-6 pb-28 lg:pb-0">
      <PageHeader
        title={title}
        subtitle={shown?.variety || undefined}
        backTo="/admin/listings"
        badge={<StatusBadge kind="listing" value={data.status} />}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          {pending ? (
            <Card>
              <CardHeader>
                <CardTitle>{t('admin.listings.compareTitle')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <RevisionCompare live={data.live_revision && data.live_revision.id !== pending.id ? data.live_revision : null} next={pending} />
              </CardContent>
            </Card>
          ) : (
            shown && (
              <Card>
                <CardHeader>
                  <CardTitle>{t('admin.listings.currentVersion')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <RevisionCompare live={shown} />
                </CardContent>
              </Card>
            )
          )}

          {pending && data.live_revision && data.live_revision.id !== pending.id && (
            <Card>
              <CardHeader>
                <CardTitle>{t('admin.listings.liveVersion')}</CardTitle>
              </CardHeader>
              <CardContent>
                <PhotoChecks revision={data.live_revision} />
              </CardContent>
            </Card>
          )}
          {shown && (
            <Card>
              <CardHeader>
                <CardTitle>{pending ? t('admin.listings.newVersion') : t('admin.listings.photos')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">{t('admin.photos.automatedHelp')}</p>
                <PhotoChecks revision={shown} />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>{t('admin.listings.listingInfo')}</CardTitle>
            </CardHeader>
            <CardContent>
              <KeyValueList
                items={[
                  { label: t('admin.listings.askingPrice'), value: data.asking_price ? <Money value={data.asking_price} /> : null },
                  { label: t('admin.listings.stock'), value: <Quantity value={data.available_quantity} unit={unit} /> },
                  { label: t('admin.listings.minPurchase'), value: data.min_purchase_quantity ? <Quantity value={data.min_purchase_quantity} unit={unit} /> : null },
                  { label: t('admin.listings.availableFrom'), value: data.availability_date },
                  { label: t('admin.listings.grade'), value: data.farmer_grade },
                  { label: t('admin.listings.adminNote'), value: data.admin_note },
                  { label: t('admin.listings.submittedAt'), value: shown?.submitted_at ? <DateTime value={shown.submitted_at} /> : null },
                ]}
              />
            </CardContent>
          </Card>
        </div>

        <aside className="lg:self-start">
          <Card>
            <CardHeader>
              <CardTitle>{t('admin.listings.actions')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {canDecide ? (
                <>
                  <p className="text-sm">{t('admin.listings.decisionHelp')}</p>
                  {approveBlocked && (
                    <Alert variant="destructive">
                      <AlertDescription>{t('admin.listings.approveBlocked')}</AlertDescription>
                    </Alert>
                  )}
                  <DecisionButtons {...buttons} className="hidden flex-col gap-2 lg:flex" />
                </>
              ) : (
                <p className="text-sm text-muted-foreground">{t('admin.listings.noDecision')}</p>
              )}
              {canRemove && (
                <div className="space-y-2 border-t pt-3">
                  <p className="text-sm text-muted-foreground">{t('admin.listings.removeHelp')}</p>
                  <LoadingButton variant="outline" className="h-11 w-full" disabled={busy !== null} onClick={() => setDialog('remove')}>
                    <Trash2 className="size-5" aria-hidden="true" />
                    {t('admin.listings.remove')}
                  </LoadingButton>
                </div>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>

      {canDecide && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-card p-3 lg:hidden">
          <DecisionButtons {...buttons} className="mx-auto flex max-w-2xl flex-col gap-2 sm:flex-row sm:[&>*]:flex-1" />
        </div>
      )}

      <ReasonDialog
        open={dialog === 'reject'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('admin.listings.rejectTitle')}
        description={t('admin.listings.rejectText')}
        confirmText={t('admin.listings.reject')}
        pending={decide.isPending}
        onConfirm={(reason) => send('reject', reason)}
      />
      <ReasonDialog
        open={dialog === 'request-changes'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('admin.listings.changesTitle')}
        description={t('admin.listings.changesText')}
        confirmText={t('admin.listings.requestChanges')}
        pending={decide.isPending}
        onConfirm={(reason) => send('request-changes', reason)}
      />
      <ReasonDialog
        open={dialog === 'remove'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('admin.listings.removeTitle')}
        description={t('admin.listings.removeText')}
        confirmText={t('admin.listings.remove')}
        pending={remove.isPending}
        onConfirm={removeListing}
      />
    </div>
  );
}
