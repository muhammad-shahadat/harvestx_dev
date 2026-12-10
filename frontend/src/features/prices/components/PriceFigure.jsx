import { useTranslation } from 'react-i18next';
import RetailPrice from '@/components/common/RetailPrice';
import { Badge } from '@/components/ui/badge';
import { useLang } from '@/hooks/useLang';
import { formatDate, formatPricePerUnit, pickName } from '@/lib/format';

/**
 * One per-kg figure of the price gap view, labelled with its source and date; estimates are marked.
 * `kind`: 'farmGate' | 'dhakaRetail' | 'harvestx'. The Dhaka retail figure uses RetailPrice, never the farmer price style.
 * A missing figure shows the server's "No recent data" (translated).
 */
export default function PriceFigure({ kind, figure }) {
  const { t } = useTranslation();
  const lang = useLang();
  const unit = t('browse.kg');
  const hasValue = figure?.price_per_kg !== null && figure?.price_per_kg !== undefined;
  const market = figure?.market_name_bn || figure?.market_name_en ? pickName({ name_bn: figure.market_name_bn, name_en: figure.market_name_en }, lang) : '';

  if (!hasValue) {
    return (
      <div className="space-y-1 rounded-lg border border-dashed px-3 py-2">
        <p className="text-sm font-medium">{t(`prices.${kind}`)}</p>
        <p className="text-sm text-muted-foreground">{t('prices.noData')}</p>
      </div>
    );
  }
  if (kind === 'dhakaRetail') {
    return (
      <div className="space-y-1">
        <RetailPrice value={figure.price_per_kg} unit={unit} market={market} date={figure.date} />
        <FigureNote figure={figure} />
      </div>
    );
  }
  return (
    <div className="space-y-1 rounded-lg border px-3 py-1.5">
      <p className="text-sm font-medium">{t(`prices.${kind}`)}</p>
      <p className="font-medium tabular-nums">{formatPricePerUnit(figure.price_per_kg, unit, lang)}</p>
      <p className="text-sm text-muted-foreground">
        {[market, figure.date && formatDate(figure.date, lang)].filter(Boolean).join(' · ')}
      </p>
      <FigureNote figure={figure} />
    </div>
  );
}

function FigureNote({ figure }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      {figure.source && (
        <span>
          {t('prices.source')}: {figure.source}
        </span>
      )}
      {figure.is_estimate && <Badge variant="neutral">{t('prices.estimate')}</Badge>}
      {figure.listing_count > 0 && <span>{t('prices.listingCount', { count: figure.listing_count })}</span>}
    </div>
  );
}
