import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import { PageSkeleton } from '@/components/common/Skeletons';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { usePolicyVersion } from '@/features/admin/catalogueApi';
import { useLang } from '@/hooks/useLang';
import { toLocaleDigits } from '@/lib/format';

/** Reads any version of one policy, both languages. Old versions are what existing orders were shown. */
export default function PolicyReadDialog({ kind, latest, onClose }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [version, setVersion] = useState(latest);
  const policy = usePolicyVersion(kind, version);
  const versions = Array.from({ length: latest }, (_, index) => latest - index);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{t(`catalogue.policies.kinds.${kind}`)}</DialogTitle>
          <DialogDescription>{t('catalogue.policies.readText')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="policy-version">{t('catalogue.policies.versionLabel')}</Label>
          <Select value={String(version)} onValueChange={(value) => setVersion(Number(value))}>
            <SelectTrigger id="policy-version" className="h-11 w-full sm:w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {versions.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {t('catalogue.policies.version', { n: toLocaleDigits(n, lang) })}
                  {n === latest ? ` (${t('catalogue.policies.current')})` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {policy.isPending ? (
          <PageSkeleton />
        ) : policy.error ? (
          <ErrorState error={policy.error} onRetry={policy.refetch} />
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {t('catalogue.policies.effectiveFrom')} <DateTime value={policy.data.effective_from} />
            </p>
            <div className="grid gap-4 md:grid-cols-2">
              <article className="min-w-0 space-y-1" lang="bn">
                <h3 className="font-semibold">{t('common.bangla')}</h3>
                <p className="whitespace-pre-wrap break-words text-sm">{policy.data.body_bn}</p>
              </article>
              <article className="min-w-0 space-y-1" lang="en">
                <h3 className="font-semibold">{t('common.english')}</h3>
                <p className="whitespace-pre-wrap break-words text-sm">{policy.data.body_en}</p>
              </article>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
