import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import { TableSkeleton } from '@/components/common/Skeletons';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useSettingVersions } from '@/features/admin/catalogueApi';
import SettingValue from '@/features/admin/components/SettingValue';
import { toLocaleDigits } from '@/lib/format';
import { useLang } from '@/hooks/useLang';

/** Every value a setting has had, newest first, with who gave which reason. Paged with Previous and Next. */
export default function SettingVersionsDialog({ settingKey, onClose }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [page, setPage] = useState(1);
  const versions = useSettingVersions(settingKey, page);
  const pagination = versions.data?.pagination;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('catalogue.settings.historyTitle', { name: t(`catalogue.settings.keys.${settingKey}`, { defaultValue: settingKey }) })}</DialogTitle>
          <DialogDescription>{t('catalogue.settings.historyText')}</DialogDescription>
        </DialogHeader>
        {versions.isPending ? (
          <TableSkeleton columns={2} />
        ) : versions.error ? (
          <ErrorState error={versions.error} onRetry={versions.refetch} />
        ) : (
          <ol className="space-y-3">
            {versions.data.items.map((item) => (
              <li key={item.id} className="rounded-lg border p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium">
                    {t('catalogue.settings.version', { n: toLocaleDigits(item.version, lang) })}: <SettingValue value={item.value} />
                  </p>
                  <DateTime value={item.effective_from} className="text-sm text-muted-foreground" />
                </div>
                {item.reason && <p className="mt-1 text-sm text-muted-foreground">{item.reason}</p>}
              </li>
            ))}
          </ol>
        )}
        {pagination && pagination.total_pages > 1 && (
          <div className="flex items-center justify-between gap-2">
            <Button variant="outline" className="h-11" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              {t('common.previous')}
            </Button>
            <span className="text-sm text-muted-foreground">
              {t('common.pageOf', { page: toLocaleDigits(page, lang), pages: toLocaleDigits(pagination.total_pages, lang) })}
            </span>
            <Button variant="outline" className="h-11" disabled={page >= pagination.total_pages} onClick={() => setPage(page + 1)}>
              {t('common.next')}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
