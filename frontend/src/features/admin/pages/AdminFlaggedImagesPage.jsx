import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Check, ImageOff, RefreshCw, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { CardGridSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useDecidePhoto, useFlaggedImages } from '@/features/admin/api';
import { PhotoFacts } from '@/features/admin/components/PhotoChecks';
import PhotoDecisionDialog from '@/features/admin/components/PhotoDecisionDialog';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useLang } from '@/hooks/useLang';
import { pickName } from '@/lib/format';

const PAGE_SIZE = 12;

/** /admin/flagged-images: photos the automatic check doubted or the farmer sent in, with no decision yet. */
export default function AdminFlaggedImagesPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const errorMessage = useErrorMessage();
  const [params] = useSearchParams();
  const images = useFlaggedImages({ page: Number(params.get('page')) || 1, limit: PAGE_SIZE });
  const decide = useDecidePhoto();
  const [choice, setChoice] = useState(null); // { id, decision }

  function send(reason) {
    decide.mutate(
      { id: choice.id, decision: choice.decision, reason },
      {
        onSuccess: () => {
          toast.success(t(`admin.photos.done.${choice.decision}`));
          setChoice(null);
        },
        onError: (err) => {
          toast.error(errorMessage(err));
          setChoice(null);
        },
      },
    );
  }

  let body;
  if (images.isPending) body = <CardGridSkeleton />;
  else if (images.isError) body = <ErrorState error={images.error} onRetry={images.refetch} />;
  else if (images.data.items.length === 0) {
    body = <EmptyState icon={ImageOff} title={t('admin.photos.emptyTitle')} description={t('admin.photos.emptyText')} />;
  } else {
    body = (
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {images.data.items.map((photo) => {
          const crop = pickName({ name_bn: photo.crop_name_bn, name_en: photo.crop_name_en }, lang);
          const busy = decide.isPending;
          return (
            <li key={photo.id}>
              <Card className="h-full">
                <CardContent className="space-y-3">
                  <img src={photo.url} alt={crop} loading="lazy" className="aspect-[4/3] w-full rounded-md object-cover" />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">{crop}</p>
                    <StatusBadge kind="listing" value={photo.listing_status} />
                  </div>
                  <PhotoFacts photo={photo} />
                  <Link to={`/admin/listings/${photo.listing_id}`} className="inline-flex min-h-11 items-center text-sm text-primary underline-offset-4 hover:underline">
                    {t('admin.photos.viewListing')}
                  </Link>
                  <div className="flex flex-col gap-2">
                    <Button className="h-11" disabled={busy} onClick={() => setChoice({ id: photo.id, decision: 'approved' })}>
                      <Check className="size-5" aria-hidden="true" />
                      {t('admin.photos.approve')}
                    </Button>
                    <Button variant="outline" className="h-11" disabled={busy} onClick={() => setChoice({ id: photo.id, decision: 'replacement_required' })}>
                      <RefreshCw className="size-5" aria-hidden="true" />
                      {t('admin.photos.replace')}
                    </Button>
                    <Button variant="destructive" className="h-11" disabled={busy} onClick={() => setChoice({ id: photo.id, decision: 'rejected' })}>
                      <X className="size-5" aria-hidden="true" />
                      {t('admin.photos.reject')}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t('admin.photos.title')} subtitle={t('admin.photos.subtitle')} />
      <p className="text-sm text-muted-foreground">{t('admin.photos.automatedHelp')}</p>
      {body}
      <Pagination pagination={images.data?.pagination} />
      <PhotoDecisionDialog
        decision={choice?.decision ?? null}
        pending={decide.isPending}
        onCancel={() => setChoice(null)}
        onConfirm={send}
      />
    </div>
  );
}
