import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { COMPARED_FIELDS, changedFields } from '@/features/admin/moderation';
import { useLang } from '@/hooks/useLang';
import { formatQuantity, pickName, toLocaleDigits } from '@/lib/format';
import { cn } from '@/lib/utils';

function useFieldText() {
  const { t } = useTranslation();
  const lang = useLang();
  return (name, revision) => {
    if (!revision) return '';
    const place = (prefix) => pickName({ name_bn: revision[`${prefix}_name_bn`], name_en: revision[`${prefix}_name_en`] }, lang);
    switch (name) {
      case 'crop':
        return place('crop');
      case 'district':
        return place('district');
      case 'upazila':
        return place('upazila');
      case 'packaging':
        return revision.packaging
          .map((p) => `${t(`browse.packagingTypes.${p.packaging_type}`, { defaultValue: p.packaging_type })} · ${formatQuantity(p.weight_kg, t('browse.kg'), lang)}`)
          .join(', ');
      case 'photos':
        return t('admin.listings.photoCount', { n: toLocaleDigits(revision.photos.length, lang) });
      default:
        return revision[name] ?? '';
    }
  };
}

/**
 * The live version beside the version waiting for review, field by field; changed fields are marked.
 * With no `live` (a first submission) every field is new. `live` and `next` are admin listing revisions.
 * With no `next` only the `live` column shows (nothing is waiting).
 */
export default function RevisionCompare({ live, next }) {
  const { t } = useTranslation();
  const text = useFieldText();
  const changed = changedFields(live, next);
  const columns = next ? 'md:grid-cols-[10rem_1fr_1fr]' : 'md:grid-cols-[10rem_1fr]';
  return (
    <div className="overflow-hidden rounded-lg border">
      <div className={cn('hidden gap-4 bg-muted px-4 py-2 text-sm font-medium md:grid', columns)}>
        <span />
        <span>{next ? t('admin.listings.liveVersion') : t('admin.listings.currentVersion')}</span>
        {next && <span>{t('admin.listings.newVersion')}</span>}
      </div>
      <dl className="divide-y">
        {COMPARED_FIELDS.map((name) => {
          const isChanged = changed.includes(name);
          const before = text(name, live) || t('admin.listings.notSet');
          const after = text(name, next) || t('admin.listings.notSet');
          return (
            <div
              key={name}
              data-changed={isChanged || undefined}
              className={cn('grid gap-1 px-4 py-3 md:gap-4', columns, isChanged && 'bg-warning-bg')}
            >
              <dt className="flex items-center gap-2 text-sm text-muted-foreground">
                {t(`admin.listings.fields.${name}`)}
                {isChanged && <Badge variant="warning">{t('admin.listings.changed')}</Badge>}
              </dt>
              <dd className="min-w-0 break-words">
                {next && <span className="text-xs text-muted-foreground md:hidden">{t('admin.listings.liveVersion')}: </span>}
                {live ? before : t('admin.listings.noLive')}
              </dd>
              {next && (
                <dd className={cn('min-w-0 break-words', isChanged && 'font-medium')}>
                  <span className="text-xs text-muted-foreground md:hidden">{t('admin.listings.newVersion')}: </span>
                  {after}
                </dd>
              )}
            </div>
          );
        })}
      </dl>
    </div>
  );
}
