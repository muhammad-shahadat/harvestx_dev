import { useTranslation } from 'react-i18next';
import { formatDate, formatPricePerUnit, pickName } from '@/lib/format';
import { useLang } from '@/hooks/useLang';
import { cn } from '@/lib/utils';

/**
 * Retail market price (FR-33c). Info colour and a dashed border, with its own label, so it never
 * looks like the farmer's asking price. `market` is an object with name_bn and name_en; `date` is YYYY-MM-DD.
 */
export default function RetailPrice({ value, unit, market, date, className }) {
  const { t } = useTranslation();
  const lang = useLang();
  const marketName = typeof market === 'string' ? market : pickName(market, lang);
  return (
    <div
      className={cn(
        'inline-flex flex-col gap-0.5 rounded-lg border border-dashed border-info bg-info-bg px-3 py-1.5 text-info',
        className,
      )}
    >
      <span className="text-sm font-medium">{t('price.retail')}</span>
      <span className="font-medium tabular-nums">{formatPricePerUnit(value, unit, lang)}</span>
      {(marketName || date) && (
        <span className="text-sm">{[marketName, date && formatDate(date, lang)].filter(Boolean).join(' · ')}</span>
      )}
    </div>
  );
}
