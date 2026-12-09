import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import { TableSkeleton } from '@/components/common/Skeletons';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { usePriceEntryRevisions } from '@/features/admin/catalogueApi';
import { useLang } from '@/hooks/useLang';
import { toLocaleDigits } from '@/lib/format';

const show = (value, lang) => (value === null || value === undefined ? '—' : toLocaleDigits(String(value), lang));

/** Every correction of one price entry: what each field was, what it became, who gave which reason. */
export default function PriceRevisionsDialog({ entry, onClose }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [page, setPage] = useState(1);
  const revisions = usePriceEntryRevisions(entry.id, page);
  const pagination = revisions.data?.pagination;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('catalogue.prices.historyTitle')}</DialogTitle>
          <DialogDescription>{t('catalogue.prices.historyText')}</DialogDescription>
        </DialogHeader>
        {revisions.isPending ? (
          <TableSkeleton columns={2} />
        ) : revisions.error ? (
          <ErrorState error={revisions.error} onRetry={revisions.refetch} />
        ) : revisions.data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('catalogue.prices.noRevisions')}</p>
        ) : (
          <ol className="space-y-3">
            {revisions.data.items.map((revision) => (
              <li key={revision.id} className="space-y-2 rounded-lg border p-3">
                <DateTime value={revision.changed_at} className="text-sm text-muted-foreground" />
                <ul className="space-y-1 text-sm">
                  {Object.keys(revision.new_values ?? {}).map((field) => (
                    <li key={field}>
                      <span className="font-medium">{t(`catalogue.prices.fields.${field}`, { defaultValue: field })}</span>:{' '}
                      <span className="text-muted-foreground line-through">{show(revision.old_values?.[field], lang)}</span> →{' '}
                      <span>{show(revision.new_values[field], lang)}</span>
                    </li>
                  ))}
                </ul>
                {revision.reason && <p className="text-sm">{revision.reason}</p>}
              </li>
            ))}
          </ol>
        )}
        {pagination && pagination.total_pages > 1 && (
          <div className="flex items-center justify-between gap-2">
            <Button variant="outline" className="h-11" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              {t('common.previous')}
            </Button>
            <Button variant="outline" className="h-11" disabled={page >= pagination.total_pages} onClick={() => setPage(page + 1)}>
              {t('common.next')}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
