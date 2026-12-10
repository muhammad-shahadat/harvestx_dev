import { ImageOff, MapPinOff, MapPin } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import StatusBadge from '@/components/common/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { placeOf } from '@/features/browse/listingFields';
import { useLang } from '@/hooks/useLang';
import { pickName } from '@/lib/format';

/** Facts about one photo for a reviewer: GPS present or missing, and the automatic check, labelled as automatic. */
export function PhotoFacts({ photo }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1">
        <StatusBadge kind="aiCheck" value={photo.ai_result} />
        <span className="text-xs text-muted-foreground">{t('admin.photos.automated')}</span>
      </div>
      {photo.ai_crop_name_checked && (
        <p className="text-sm">{t('admin.photos.seenAs', { crop: photo.ai_crop_name_checked })}</p>
      )}
      <div className="flex flex-wrap items-center gap-1">
        <Badge variant={photo.gps_missing ? 'warning' : 'neutral'}>
          {photo.gps_missing ? (
            <MapPinOff className="size-4" aria-hidden="true" />
          ) : (
            <MapPin className="size-4" aria-hidden="true" />
          )}
          {photo.gps_missing ? t('admin.photos.gpsMissing') : t('admin.photos.gpsPresent')}
        </Badge>
        {photo.farmer_sent_to_review && <Badge variant="info">{t('admin.photos.sentByFarmer')}</Badge>}
        {photo.admin_image_decision && (
          <Badge variant="neutral">{t(`admin.photos.decision.${photo.admin_image_decision}`)}</Badge>
        )}
      </div>
    </div>
  );
}

/** The photos of one version, each with its facts. */
export default function PhotoChecks({ revision }) {
  const { t } = useTranslation();
  const lang = useLang();
  const crop = pickName(placeOf(revision, 'crop'), lang);
  if (revision.photos.length === 0) {
    return (
      <div className="flex aspect-[4/3] items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <ImageOff className="size-8" aria-hidden="true" />
        <span className="sr-only">{t('admin.listings.noPhotos')}</span>
      </div>
    );
  }
  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {revision.photos.map((photo) => (
        <li key={photo.id} className="space-y-2">
          <img src={photo.url} alt={crop} loading="lazy" className="aspect-[4/3] w-full rounded-md object-cover" />
          <PhotoFacts photo={photo} />
        </li>
      ))}
    </ul>
  );
}
