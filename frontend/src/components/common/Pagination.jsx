import { useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { toLocaleDigits } from '@/lib/format';
import { useLang } from '@/hooks/useLang';

/** Reads and writes `page` in the URL. `pagination` is the server's `{ page, limit, total, total_pages }`. */
export default function Pagination({ pagination }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [params, setParams] = useSearchParams();
  if (!pagination || pagination.total === 0) return null;

  const { page, total, total_pages: totalPages } = pagination;

  function go(next) {
    const copy = new URLSearchParams(params);
    if (next <= 1) copy.delete('page');
    else copy.set('page', String(next));
    setParams(copy);
  }

  return (
    <nav
      className="flex flex-wrap items-center justify-between gap-3"
      aria-label={t('common.pagination')}
    >
      <p className="text-sm text-muted-foreground">
        {t('common.totalCount', { total: toLocaleDigits(total, lang) })}
      </p>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          className="h-11"
          disabled={page <= 1}
          onClick={() => go(page - 1)}
        >
          <ChevronLeft className="size-5" aria-hidden="true" />
          {t('common.previous')}
        </Button>
        <span className="text-sm tabular-nums" aria-current="page">
          {t('common.pageOf', {
            page: toLocaleDigits(page, lang),
            pages: toLocaleDigits(totalPages, lang),
          })}
        </span>
        <Button
          variant="outline"
          className="h-11"
          disabled={page >= totalPages}
          onClick={() => go(page + 1)}
        >
          {t('common.next')}
          <ChevronRight className="size-5" aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}
