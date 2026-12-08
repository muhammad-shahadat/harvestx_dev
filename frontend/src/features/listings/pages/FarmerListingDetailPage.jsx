import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Pause, Pencil, Play, Archive, PackagePlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import KeyValueList from '@/components/common/KeyValueList';
import LoadingButton from '@/components/common/LoadingButton';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import PricePerUnit from '@/components/common/PricePerUnit';
import Quantity from '@/components/common/Quantity';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useArchiveListing, useMyListing, usePauseListing, useResumeListing } from '@/features/listings/api';
import RevisionPanel from '@/features/listings/components/RevisionPanel';
import StockAdjustDialog from '@/features/listings/components/StockAdjustDialog';
import StockMovements from '@/features/listings/components/StockMovements';
import { canAdjustStock, canArchive, canEditListing, canPause, canResume } from '@/features/listings/listingActions';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useLang } from '@/hooks/useLang';
import { isApiError } from '@/lib/errors';
import { formatDate, pickName } from '@/lib/format';

/** /farmer/listings/:id: live and newer version side by side, review reasons, actions by status, stock and its history. */
export default function FarmerListingDetailPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const errorMessage = useErrorMessage();
  const { id } = useParams();
  const listing = useMyListing(id);
  const pause = usePauseListing();
  const resume = useResumeListing();
  const archive = useArchiveListing();
  const [confirming, setConfirming] = useState(null);
  const [adjusting, setAdjusting] = useState(false);

  if (listing.isPending) return <PageSkeleton />;
  if (listing.isError) {
    if (isApiError(listing.error) && listing.error.status === 404) return <NotFoundState />;
    return <ErrorState error={listing.error} onRetry={listing.refetch} />;
  }

  const data = listing.data;
  const unit = { name_bn: data.unit_name_bn, name_en: data.unit_name_en };
  const shownRevision = data.live_revision ?? data.latest_revision;
  const title = shownRevision
    ? pickName({ name_bn: shownRevision.crop_name_bn, name_en: shownRevision.crop_name_en }, lang)
    : t('farmerListings.untitled');
  const pending = Boolean(data.latest_revision && data.live_revision);

  const actions = {
    pause: { mutation: pause, done: 'farmerListings.paused' },
    resume: { mutation: resume, done: 'farmerListings.resumed' },
    archive: { mutation: archive, done: 'farmerListings.archived' },
  };

  function run(kind) {
    const { mutation, done } = actions[kind];
    mutation.mutate(id, {
      onSuccess: () => {
        toast.success(t(done));
        setConfirming(null);
      },
      onError: (err) => {
        toast.error(errorMessage(err));
        setConfirming(null);
      },
    });
  }

  const busy = pause.isPending || resume.isPending || archive.isPending;
  const panel = (
    <div className="flex flex-wrap gap-2">
      {canPause(data.status) && (
        <LoadingButton variant="outline" className="h-11" pending={pause.isPending} disabled={busy} onClick={() => setConfirming('pause')}>
          <Pause className="size-5" aria-hidden="true" />
          {t('farmerListings.pause')}
        </LoadingButton>
      )}
      {canResume(data.status) && (
        <LoadingButton className="h-11" pending={resume.isPending} disabled={busy} onClick={() => run('resume')}>
          <Play className="size-5" aria-hidden="true" />
          {t('farmerListings.resume')}
        </LoadingButton>
      )}
      {canArchive(data.status) && (
        <LoadingButton variant="outline" className="h-11" pending={archive.isPending} disabled={busy} onClick={() => setConfirming('archive')}>
          <Archive className="size-5" aria-hidden="true" />
          {t('farmerListings.archive')}
        </LoadingButton>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={title}
        subtitle={shownRevision?.variety || undefined}
        backTo="/farmer/listings"
        badge={<StatusBadge kind="listing" value={data.status} />}
        actions={
          canEditListing(data.status) && (
            <Button asChild className="h-11" variant="outline">
              <Link to={`/farmer/listings/${id}/edit`}>
                <Pencil className="size-5" aria-hidden="true" />
                {t('farmerListings.edit')}
              </Link>
            </Button>
          )
        }
      />

      {data.admin_note && (
        <Alert>
          <AlertTitle>{t('farmerListings.adminNote')}</AlertTitle>
          <AlertDescription>{data.admin_note}</AlertDescription>
        </Alert>
      )}
      {pending && (
        <Alert>
          <AlertTitle>{t('farmerListings.pendingChanges')}</AlertTitle>
          <AlertDescription>{t('farmerListings.pendingChangesHelp')}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <div className={pending ? 'grid gap-6 xl:grid-cols-2' : 'space-y-6'}>
            {data.live_revision && (
              <RevisionPanel title={pending ? t('farmerListings.liveVersion') : t('farmerListings.content')} revision={data.live_revision} />
            )}
            {data.latest_revision && (
              <RevisionPanel
                title={data.live_revision ? t('farmerListings.newVersion') : t('farmerListings.content')}
                revision={data.latest_revision}
              />
            )}
          </div>
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t('farmerListings.stockHistory')}</CardTitle>
            </CardHeader>
            <CardContent>
              <StockMovements listingId={id} unit={unit} />
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t('farmerListings.stockAndPrice')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <KeyValueList
                showEmpty
                items={[
                  {
                    label: t('farmerListings.stock'),
                    value: (
                      <span className="inline-flex flex-wrap items-center justify-end gap-2">
                        <Quantity value={data.available_quantity} unit={unit} />
                        {data.out_of_stock && <Badge variant="neutral">{t('farmerListings.outOfStock')}</Badge>}
                      </span>
                    ),
                  },
                  {
                    label: t('farmerListings.price'),
                    value:
                      data.asking_price === null ? (
                        t('farmerListings.priceNotSet')
                      ) : (
                        <PricePerUnit value={data.asking_price} unit={unit} />
                      ),
                  },
                  { label: t('farmerListings.minPurchase'), value: <Quantity value={data.min_purchase_quantity} unit={unit} /> },
                  { label: t('farmerListings.availableFrom'), value: data.availability_date && formatDate(data.availability_date, lang) },
                  { label: t('farmerListings.grade'), value: data.farmer_grade && t(`farmerListings.gradeValue.${data.farmer_grade}`, { defaultValue: data.farmer_grade }) },
                  { label: t('farmerListings.publishedAt'), value: data.published_at && <DateTime value={data.published_at} /> },
                ]}
              />
              {canAdjustStock(data.status) && (
                <Button variant="outline" className="h-11 w-full" onClick={() => setAdjusting(true)}>
                  <PackagePlus className="size-5" aria-hidden="true" />
                  {t('farmerListings.adjustStock')}
                </Button>
              )}
            </CardContent>
          </Card>
          {(canPause(data.status) || canResume(data.status) || canArchive(data.status)) && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">{t('farmerListings.actions')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">{t(`farmerListings.actionHelp.${data.status}`, { defaultValue: t('farmerListings.actionHelp.default') })}</p>
                {panel}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirming === 'pause'}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={t('farmerListings.confirmPause.title')}
        description={t('farmerListings.confirmPause.body')}
        confirmText={t('farmerListings.pause')}
        pending={pause.isPending}
        onConfirm={() => run('pause')}
      />
      <ConfirmDialog
        open={confirming === 'archive'}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={t('farmerListings.confirmArchive.title')}
        description={t('farmerListings.confirmArchive.body')}
        confirmText={t('farmerListings.archive')}
        destructive
        pending={archive.isPending}
        onConfirm={() => run('archive')}
      />
      <StockAdjustDialog
        open={adjusting}
        onOpenChange={setAdjusting}
        listingId={id}
        unitName={pickName(unit, lang)}
        onDone={() => toast.success(t('farmerListings.stockSaved'))}
      />
    </div>
  );
}
