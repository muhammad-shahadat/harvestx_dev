import { ImageOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import KeyValueList from '@/components/common/KeyValueList';
import StatusBadge from '@/components/common/StatusBadge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { placeOf } from '@/features/browse/listingFields';
import { useLang } from '@/hooks/useLang';
import { formatQuantity, pickName } from '@/lib/format';

/** One version of the reviewed content (crop, place, photos, packaging) with the reviewer's reason and the automated photo checks. Read only. */
export default function RevisionPanel({ title, revision }) {
  const { t } = useTranslation();
  const lang = useLang();
  const crop = pickName(placeOf(revision, 'crop'), lang);
  const place = [pickName(placeOf(revision, 'upazila'), lang), pickName(placeOf(revision, 'district'), lang)]
    .filter(Boolean)
    .join(', ');
  const packaging = revision.packaging
    .map((p) => `${t(`browse.packagingTypes.${p.packaging_type}`, { defaultValue: p.packaging_type })} · ${formatQuantity(p.weight_kg, t('browse.kg'), lang)}`)
    .join(', ');

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-lg">{title}</CardTitle>
        <StatusBadge kind="revision" value={revision.status} />
      </CardHeader>
      <CardContent className="space-y-4">
        {revision.review_reason && (
          <Alert>
            <AlertTitle>{t('farmerListings.reviewReason')}</AlertTitle>
            <AlertDescription>
              <p>{revision.review_reason}</p>
              {revision.reviewed_at && (
                <p className="text-muted-foreground">
                  <DateTime value={revision.reviewed_at} />
                </p>
              )}
            </AlertDescription>
          </Alert>
        )}
        {revision.photos.length === 0 ? (
          <div className="flex aspect-[4/3] items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <ImageOff className="size-8" aria-hidden="true" />
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {revision.photos.map((photo) => (
              <li key={photo.id} className="space-y-1">
                <img src={photo.url} alt={crop} loading="lazy" className="aspect-[4/3] w-full rounded-md object-cover" />
                <div className="flex flex-wrap items-center gap-1">
                  <StatusBadge kind="aiCheck" value={photo.ai_result} />
                  {photo.admin_image_decision && (
                    <Badge variant="neutral">
                      {t(`farmerListings.imageDecision.${photo.admin_image_decision}`, { defaultValue: photo.admin_image_decision })}
                    </Badge>
                  )}
                </div>
                {photo.ai_crop_name_checked && (
                  <p className="text-xs text-muted-foreground">
                    {t('farmerListings.aiSaw', { crop: photo.ai_crop_name_checked })}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
        {revision.photos.length > 0 && <p className="text-xs text-muted-foreground">{t('farmerListings.aiAutomated')}</p>}
        {revision.ai_check_summary && (
          <p className="text-sm">
            {t('farmerListings.aiSummary')}: {t(`farmerListings.aiSummaryValue.${revision.ai_check_summary}`, { defaultValue: revision.ai_check_summary })}
          </p>
        )}
        <KeyValueList
          items={[
            { label: t('farmerListings.crop'), value: crop },
            { label: t('farmerListings.variety'), value: revision.variety },
            { label: t('farmerListings.description'), value: revision.description },
            { label: t('farmerListings.place'), value: place },
            { label: t('farmerListings.pickupArea'), value: revision.pickup_area },
            { label: t('farmerListings.packaging'), value: packaging },
            { label: t('farmerListings.submittedAt'), value: revision.submitted_at && <DateTime value={revision.submitted_at} /> },
          ]}
        />
      </CardContent>
    </Card>
  );
}
